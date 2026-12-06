import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "./rate-limiter.mjs";

const actor = { type: "STUDENT", studentId: "00000000-0000-4000-8000-000000000001" };

test("uses shared atomic per-actor route buckets and returns a denial after policy limit", async () => {
  let hits = 0;
  const pool = { async query(sql, params) {
    assert.match(sql, /ON CONFLICT/);
    assert.deepEqual(params.slice(0, 3), ["STUDENT", actor.studentId, "attempt-start"]);
    hits += 1;
    return { rows: [{ hit_count: hits, retry_after_seconds: 30 }] };
  }};
  const limiter = createRateLimiter(pool);
  for (let i = 0; i < 5; i++) assert.equal((await limiter.consume({ principal: actor, routeKey: "attempt-start" })).allowed, true);
  const denied = await limiter.consume({ principal: actor, routeKey: "attempt-start" });
  assert.equal(denied.allowed, false);
  assert.equal(denied.limit, 5);
  assert.ok(denied.retryAfterSeconds > 0);
});

test("isolates limits by authenticated actor and route", async () => {
  const calls = [];
  const pool = { async query(_sql, params) {
    calls.push(params);
    return { rows: [{ hit_count: 1, retry_after_seconds: 30 }] };
  }};
  const limiter = createRateLimiter(pool);
  await limiter.consume({ principal: actor, routeKey: "attempt-start" });
  await limiter.consume({ principal: { type: "STUDENT", studentId: "00000000-0000-4000-8000-000000000002" }, routeKey: "attempt-start" });
  await limiter.consume({ principal: actor, routeKey: "attempt-submit" });
  assert.notEqual(calls[0][1], calls[1][1]);
  assert.notEqual(calls[0][2], calls[2][2]);
});

test("rejects malformed or unsupported principals", async () => {
  const limiter = createRateLimiter({ query: async () => ({ rows: [] }) });
  await assert.rejects(() => limiter.consume({ principal: { type: "SERVICE" }, routeKey: "attempt-start" }), { code: "RATE_LIMIT_PRINCIPAL_INVALID" });
});

test("applies the strict account-provisioning quota to the actual authenticated route key", async () => {
  const limiter = createRateLimiter({ query: async (_sql, params) => ({
    rows: [{ hit_count: 1, retry_after_seconds: 60 }]
  }) });
  const result = await limiter.consume({
    principal: { type: "STAFF", staffId: "00000000-0000-4000-8000-000000000003" },
    routeKey: "admin-staff-account-create"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.limit, 8);
  assert.equal(result.remaining, 7);
});
