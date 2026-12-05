import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticationService } from "./authentication.mjs";

test("rejects missing bearer token", async () => {
  const service = createAuthenticationService({ tokenVerifier: { verify: async () => ({}) }, accountRepository: { resolvePrincipal: async () => null } });
  await assert.rejects(() => service.authenticateAuthorizationHeader(null), { code: "AUTHENTICATION_REQUIRED" });
});

test("does not trust role claims from the access token", async () => {
  const service = createAuthenticationService({
    tokenVerifier: { verify: async () => ({ sub: "subject-1", iss: "https://issuer.example", aud: "elrazi-exam", role: "SUPER_ADMIN" }) },
    accountRepository: { resolvePrincipal: async () => ({ type: "STUDENT", studentId: "student-1" }) }
  });
  const principal = await service.authenticateAuthorizationHeader("Bearer signed-token");
  assert.deepEqual(principal, { type: "STUDENT", studentId: "student-1" });
});

test("rejects invalid cryptographic token", async () => {
  const service = createAuthenticationService({ tokenVerifier: { verify: async () => { throw new Error("bad signature"); } }, accountRepository: { resolvePrincipal: async () => null } });
  await assert.rejects(() => service.authenticateAuthorizationHeader("Bearer invalid"), { code: "INVALID_ACCESS_TOKEN" });
});
