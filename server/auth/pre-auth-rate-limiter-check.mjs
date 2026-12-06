import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createPreAuthRateLimiter, resolveLoginClientAddress } from "./pre-auth-rate-limiter.mjs";

const socket = remoteAddress => ({ socket: { remoteAddress }, headers: {} });

test("direct client address ignores an untrusted forwarded-for header and normalizes mapped IPv4", () => {
  const request = { ...socket("::ffff:203.0.113.8"), headers: { "x-forwarded-for": "198.51.100.4" } };
  assert.equal(resolveLoginClientAddress(request), "ipv4:cb007108");
});

test("trusted proxy chain resolves the first untrusted hop from the right", () => {
  const request = {
    ...socket("10.0.0.2"),
    headers: { "x-forwarded-for": "198.51.100.5, 10.0.0.1" }
  };
  assert.equal(resolveLoginClientAddress(request, { trustedProxyIps: ["10.0.0.1", "10.0.0.2"] }), "ipv4:c6336405");
});

test("malformed forwarded address from a trusted proxy fails closed", () => {
  const request = { ...socket("10.0.0.2"), headers: { "x-forwarded-for": "not-an-ip" } };
  assert.equal(resolveLoginClientAddress(request, { trustedProxyIps: ["10.0.0.2"] }), null);
});

test("distributed limiter stores only purpose-separated 32-byte fingerprints", async () => {
  const seen = [], sql = [];
  const fingerprintProvider = {
    async fingerprint(value, context) {
      seen.push({ value, context });
      return createHmac("sha256", "test-only-secret").update(JSON.stringify(context) + "\0" + value).digest();
    }
  };
  const pool = { async query(statement, values) {
    sql.push({ statement: String(statement), values });
    return { rows: [{ allowed: true, hit_count: 1, retry_after_seconds: values[3] }] };
  }};
  const limiter = createPreAuthRateLimiter({ pool, fingerprintProvider });
  const result = await limiter.consume({
    identifier: "  STUDENT@ELRAZI.EDU.SD ",
    request: socket("203.0.113.9")
  });
  assert.deepEqual(result, { allowed: true, retryAfterSeconds: 0 });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].value, "ipv4:cb007109");
  assert.equal(seen[1].value, "student@elrazi.edu.sd");
  assert.equal(seen[0].context.entityType, "LOGIN_IP");
  assert.equal(seen[1].context.entityType, "LOGIN_IDENTIFIER");
  assert.ok(seen.every(item => item.context.purpose === "elrazi-preauth-login-rate-limit"));
  assert.equal(sql.length, 2);
  assert.ok(sql.every(call => call.statement.includes("consume_identity_login_rate_limit")));
  assert.ok(sql.every(call => Buffer.isBuffer(call.values[1]) && call.values[1].length === 32));
  assert.ok(sql.every(call => !call.values.includes("student@elrazi.edu.sd") && !call.values.includes("203.0.113.9")));
  assert.deepEqual(sql.map(call => [call.values[0], call.values[2], call.values[3]]), [
    ["IP", 60, 300],
    ["IDENTIFIER", 8, 900]
  ]);
});

test("limiter denies when either IP or identifier bucket is exhausted and returns the longest retry", async () => {
  let call = 0;
  const limiter = createPreAuthRateLimiter({
    pool: { async query() {
      call += 1;
      return { rows: [{ allowed: call !== 2, hit_count: call === 2 ? 9 : 1, retry_after_seconds: call === 2 ? 740 : 120 }] };
    }},
    fingerprintProvider: { async fingerprint(value) { return createHmac("sha256", "test").update(value).digest(); } }
  });
  const result = await limiter.consume({ identifier: "student-1", request: socket("192.0.2.10") });
  assert.deepEqual(result, { allowed: false, retryAfterSeconds: 740 });
  assert.equal(call, 2);
});

test("limiter fails closed when KMS fingerprinting or PostgreSQL storage is unavailable", async () => {
  const request = socket("192.0.2.11");
  const unavailableKms = createPreAuthRateLimiter({
    pool: { async query() { throw new Error("should not reach storage"); } },
    fingerprintProvider: { async fingerprint() { throw new Error("KMS unavailable"); } }
  });
  await assert.rejects(unavailableKms.consume({ identifier: "student-1", request }), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });

  const unavailableDb = createPreAuthRateLimiter({
    pool: { async query() { throw new Error("database unavailable"); } },
    fingerprintProvider: { async fingerprint(value) { return createHmac("sha256", "test").update(value).digest(); } }
  });
  await assert.rejects(unavailableDb.consume({ identifier: "student-1", request }), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
});

test("limiter rejects missing socket address instead of trusting forwarded headers", async () => {
  const limiter = createPreAuthRateLimiter({
    pool: { async query() { throw new Error("should not reach storage"); } },
    fingerprintProvider: { async fingerprint(value) { return createHmac("sha256", "test").update(value).digest(); } }
  });
  await assert.rejects(
    limiter.consume({ identifier: "student-1", request: { headers: { "x-forwarded-for": "203.0.113.1" } } }),
    { code: "PRE_AUTH_CLIENT_ADDRESS_UNAVAILABLE" }
  );
});


test("IPv6 socket addresses normalize to a stable 128-bit representation", () => {
  assert.equal(
    resolveLoginClientAddress(socket("2001:db8::1")),
    "ipv6:20010db8000000000000000000000001"
  );
});
