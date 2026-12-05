import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createOidcTokenVerifier } from "./oidc-token-verifier.mjs";

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "key-1", kty: "RSA", use: "sig", alg: "RS256" };
const makeToken = (claims, header = { alg: "RS256", typ: "JWT", kid: "key-1" }) => {
  const input = b64(header) + "." + b64(claims);
  return input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
};
const claims = { iss: "https://issuer.example", aud: "elrazi-exam-api", sub: "subject-1", exp: 2000000000 };

function verifier({ keys = [jwk], now = () => 1900000000 } = {}) {
  return createOidcTokenVerifier({
    issuer: "https://issuer.example", audience: "elrazi-exam-api",
    jwksUrl: "https://issuer.example/jwks",
    now, fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify({ keys }) })
  });
}

test("verifies a correctly signed RS256 token and its issuer/audience/time claims", async () => {
  const result = await verifier().verify(makeToken(claims));
  assert.equal(result.sub, "subject-1");
});

test("rejects wrong issuer, audience, expired and not-yet-valid tokens", async () => {
  for (const altered of [
    { ...claims, iss: "https://attacker.example" },
    { ...claims, aud: "another-api" },
    { ...claims, exp: 1800000000 },
    { ...claims, nbf: 2000000001 }
  ]) await assert.rejects(verifier().verify(makeToken(altered)), { code: "INVALID_ACCESS_TOKEN" });
});

test("rejects unsupported algorithms, unknown signing keys and malformed tokens", async () => {
  await assert.rejects(verifier().verify(makeToken(claims, { alg: "none", kid: "key-1" })), { code: "INVALID_ACCESS_TOKEN" });
  await assert.rejects(verifier({ keys: [] }).verify(makeToken(claims)), { code: "INVALID_ACCESS_TOKEN" });
  await assert.rejects(verifier().verify("not.a.valid.token"), { code: "INVALID_ACCESS_TOKEN" });
});

test("requires explicit HTTPS provider configuration", () => {
  assert.throws(() => createOidcTokenVerifier({ issuer: "http://issuer", audience: "api", jwksUrl: "http://jwks" }), /HTTPS OIDC/);
});

test("requires authorized party for tokens with multiple audiences", async () => {
  await assert.rejects(verifier().verify(makeToken({ ...claims, aud: ["elrazi-exam-api", "other"] })), { code: "INVALID_ACCESS_TOKEN" });
  const accepted = await verifier().verify(makeToken({ ...claims, aud: ["elrazi-exam-api", "other"], azp: "elrazi-exam-api" }));
  assert.equal(accepted.sub, "subject-1");
});

test("rejects unsupported critical JOSE headers", async () => {
  await assert.rejects(verifier().verify(makeToken(claims, { alg: "RS256", kid: "key-1", crit: ["unknown"] })), { code: "INVALID_ACCESS_TOKEN" });
});
