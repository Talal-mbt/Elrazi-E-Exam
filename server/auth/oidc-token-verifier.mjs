import { createPublicKey, verify as verifySignature } from "node:crypto";

const fail = () => Object.assign(new Error("INVALID_ACCESS_TOKEN"), { code: "INVALID_ACCESS_TOKEN" });
const decodePart = (part) => {
  if (typeof part !== "string" || !/^[A-Za-z0-9_-]+$/.test(part)) throw fail();
  try { return Buffer.from(part, "base64url"); } catch { throw fail(); }
};
const parseJsonPart = (part) => {
  try { return JSON.parse(decodePart(part).toString("utf8")); } catch { throw fail(); }
};

/**
 * Minimal OIDC access-token verifier restricted to RS256 and an explicitly configured JWKS URL.
 * Configure JWKS_URL from the university identity provider's trusted discovery metadata.
 */
export function createOidcTokenVerifier({
  issuer,
  audience,
  jwksUrl,
  fetchImpl = fetch,
  now = () => Math.floor(Date.now() / 1000),
  cacheTtlMs = 300000
}) {
  if (typeof issuer !== "string" || !issuer.startsWith("https://") ||
      typeof audience !== "string" || !audience ||
      typeof jwksUrl !== "string" || !jwksUrl.startsWith("https://")) {
    throw new TypeError("HTTPS OIDC_ISSUER, OIDC_AUDIENCE and OIDC_JWKS_URL are required.");
  }
  let cachedKeys = null;
  let cacheExpiresAt = 0;

  async function loadKeys(force = false) {
    if (!force && cachedKeys && Date.now() < cacheExpiresAt) return cachedKeys;
    let response;
    try {
      response = await fetchImpl(jwksUrl, {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(5000)
      });
    } catch { throw fail(); }
    if (!response.ok) throw fail();
    let document;
    try {
      const body = await response.text();
      if (Buffer.byteLength(body, "utf8") > 262144) throw fail();
      document = JSON.parse(body);
    } catch { throw fail(); }
    if (!Array.isArray(document?.keys) || document.keys.length > 100) throw fail();
    const keys = new Map();
    for (const jwk of document.keys) {
      if (jwk?.kty === "RSA" && jwk?.use === "sig" && jwk?.alg === "RS256" &&
          typeof jwk?.kid === "string" && jwk.kid.length <= 256 && jwk.n && jwk.e) {
        keys.set(jwk.kid, jwk);
      }
    }
    if (!keys.size) throw fail();
    cachedKeys = keys;
    cacheExpiresAt = Date.now() + cacheTtlMs;
    return keys;
  }

  return {
    async verify(token) {
      if (typeof token !== "string" || token.length > 16384) throw fail();
      const parts = token.split(".");
      if (parts.length !== 3) throw fail();
      const header = parseJsonPart(parts[0]);
      const claims = parseJsonPart(parts[1]);
      if (header?.alg !== "RS256" || typeof header?.kid !== "string" ||
          !header.kid || header.kid.length > 256 ||
          (header.crit !== undefined && (!Array.isArray(header.crit) || header.crit.length > 0)) ||
          header.b64 === false) throw fail();

      let jwk = (await loadKeys()).get(header.kid);
      if (!jwk) jwk = (await loadKeys(true)).get(header.kid);
      if (!jwk) throw fail();

      let valid = false;
      try {
        const publicKey = createPublicKey({ key: jwk, format: "jwk" });
        if (publicKey.asymmetricKeyDetails?.modulusLength < 2048) throw fail();
        valid = verifySignature(
          "RSA-SHA256",
          Buffer.from(parts[0] + "." + parts[1], "ascii"),
          publicKey,
          decodePart(parts[2])
        );
      } catch { throw fail(); }
      if (!valid) throw fail();

      const current = now();
      const skew = 60;
      if (claims?.iss !== issuer ||
          !(claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience))) ||
          (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== audience) ||
          typeof claims.sub !== "string" || !claims.sub ||
          !Number.isFinite(claims.exp) || claims.exp <= current - skew ||
          (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > current + skew))) {
        throw fail();
      }
      return claims;
    }
  };
}
