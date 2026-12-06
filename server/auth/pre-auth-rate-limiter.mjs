import { isIP } from "node:net";

const policies = Object.freeze({
  IP: Object.freeze({ limit: 60, windowSeconds: 300 }),
  IDENTIFIER: Object.freeze({ limit: 8, windowSeconds: 900 })
});

function addressBytes(input) {
  if (typeof input !== "string" || input.length < 2 || input.length > 128 || input.includes("%")) return null;
  let value = input.trim();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  const version = isIP(value);
  if (version === 4) {
    const octets = value.split(".");
    if (octets.length !== 4) return null;
    const bytes = octets.map(part => Number(part));
    if (bytes.some(part => !Number.isInteger(part) || part < 0 || part > 255 || String(part) !== part.toString())) return null;
    return Buffer.from([4, ...bytes]);
  }
  if (version !== 6) return null;

  let ipv6 = value.toLowerCase();
  let ipv4Tail = null;
  if (ipv6.includes(".")) {
    const lastColon = ipv6.lastIndexOf(":");
    const ipv4 = addressBytes(ipv6.slice(lastColon + 1));
    if (!ipv4 || ipv4[0] !== 4) return null;
    ipv4Tail = [((ipv4[1] << 8) | ipv4[2]).toString(16), ((ipv4[3] << 8) | ipv4[4]).toString(16)];
    ipv6 = ipv6.slice(0, lastColon + 1) + ipv4Tail.join(":");
  }

  const halves = ipv6.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  const numericGroups = groups.map(group => Number.parseInt(group, 16));
  if (numericGroups.slice(0, 5).every(group => group === 0) && numericGroups[5] === 0xffff) {
    return Buffer.from([4,
      numericGroups[6] >> 8, numericGroups[6] & 255,
      numericGroups[7] >> 8, numericGroups[7] & 255
    ]);
  }
  const bytes = Buffer.alloc(17);
  bytes[0] = 6;
  numericGroups.forEach((group, index) => bytes.writeUInt16BE(group, 1 + index * 2));
  return bytes;
}

function canonicalAddress(input) {
  const bytes = addressBytes(input);
  return bytes ? (bytes[0] === 4 ? "ipv4:" : "ipv6:") + bytes.subarray(1).toString("hex") : null;
}

function parseTrustedProxySet(values) {
  const result = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    const canonical = canonicalAddress(value);
    if (!canonical) throw new TypeError("API_TRUSTED_PROXY_IPS contains an invalid IP address.");
    result.add(canonical);
  }
  return result;
}

/** Resolve the socket peer, using forwarded hops only when the direct peer is trusted. */
export function resolveLoginClientAddress(request, { trustedProxyIps = [] } = {}) {
  const peer = canonicalAddress(request?.socket?.remoteAddress ?? request?.connection?.remoteAddress ?? "");
  if (!peer) return null;
  const trusted = trustedProxyIps instanceof Set ? trustedProxyIps : parseTrustedProxySet(trustedProxyIps);
  if (!trusted.has(peer)) return peer;

  const forwarded = request?.headers?.["x-forwarded-for"];
  if (typeof forwarded !== "string" || !forwarded.trim()) return peer;
  const hops = forwarded.split(",").map(value => canonicalAddress(value.trim()));
  if (hops.some(value => !value)) return null;

  let current = peer;
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    if (!trusted.has(current)) break;
    current = hops[index];
    if (!trusted.has(current)) return current;
  }
  return current;
}

/**
 * Distributed pre-authentication limiter. KMS-backed fingerprints avoid storing
 * raw IP addresses or login identifiers; SQL writes are atomic across API instances.
 */
export function createPreAuthRateLimiter({ pool, fingerprintProvider, trustedProxyIps = [] }) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  const trusted = parseTrustedProxySet(trustedProxyIps);

  async function consume({ identifier, request }) {
    if (!fingerprintProvider || typeof fingerprintProvider.fingerprint !== "function") {
      throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
    }
    const clientAddress = resolveLoginClientAddress(request, { trustedProxyIps: trusted });
    if (!clientAddress) {
      throw Object.assign(new Error("PRE_AUTH_CLIENT_ADDRESS_UNAVAILABLE"), { code: "PRE_AUTH_CLIENT_ADDRESS_UNAVAILABLE" });
    }
    const normalizedIdentifier = typeof identifier === "string" && identifier.trim() && identifier.length <= 256
      ? identifier.trim().toLowerCase()
      : "__missing_or_invalid_identifier__";

    const buckets = [
      { type: "IP", value: clientAddress, policy: policies.IP },
      { type: "IDENTIFIER", value: normalizedIdentifier, policy: policies.IDENTIFIER }
    ];
    const decisions = [];
    for (const bucket of buckets) {
      let digest;
      try {
        digest = await fingerprintProvider.fingerprint(bucket.value, {
          purpose: "elrazi-preauth-login-rate-limit",
          entityType: "LOGIN_" + bucket.type,
          mappingVersion: "v1"
        });
      } catch {
        throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
      }
      if (!Buffer.isBuffer(digest) || digest.length !== 32) {
        throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
      }
      let result;
      try {
        result = await pool.query(
          "SELECT allowed, hit_count, retry_after_seconds FROM public.consume_identity_login_rate_limit($1, $2, $3, $4)",
          [bucket.type, digest, bucket.policy.limit, bucket.policy.windowSeconds]
        );
      } catch {
        throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
      }
      const row = result.rows?.[0];
      if (!row) throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
      decisions.push({
        allowed: row.allowed === true,
        retryAfterSeconds: Number(row.retry_after_seconds),
        hitCount: Number(row.hit_count),
        bucketType: bucket.type
      });
    }

    const denied = decisions.filter(decision => !decision.allowed);
    return Object.freeze({
      allowed: denied.length === 0,
      retryAfterSeconds: denied.length ? Math.max(...denied.map(decision => decision.retryAfterSeconds)) : 0
    });
  }

  return Object.freeze({ consume });
}
