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

test("requires an MFA-authenticated OIDC token for staff accounts that require MFA", async () => {
  const service = createAuthenticationService({
    tokenVerifier: { verify: async () => ({ sub: "staff-subject", iss: "https://issuer.example", aud: "elrazi-exam", amr: ["pwd"] }) },
    accountRepository: { resolvePrincipal: async () => ({ type: "STAFF", staffId: "staff-1", mfaRequired: true, assignments: [] }) }
  });
  await assert.rejects(() => service.authenticateAuthorizationHeader("Bearer signed-token"), { code: "MFA_REQUIRED" });
});

test("accepts a staff token only when the trusted issuer asserts an approved MFA method", async () => {
  const service = createAuthenticationService({
    tokenVerifier: { verify: async () => ({ sub: "staff-subject", iss: "https://issuer.example", aud: "elrazi-exam", amr: ["pwd", "otp"] }) },
    accountRepository: { resolvePrincipal: async () => ({ type: "STAFF", staffId: "staff-1", mfaRequired: true, assignments: [] }) }
  });
  const principal = await service.authenticateAuthorizationHeader("Bearer signed-token");
  assert.equal(principal.staffId, "staff-1");
});

test("does not impose staff MFA on student accounts", async () => {
  const service = createAuthenticationService({
    tokenVerifier: { verify: async () => ({ sub: "student-subject", iss: "https://issuer.example", aud: "elrazi-exam" }) },
    accountRepository: { resolvePrincipal: async () => ({ type: "STUDENT", studentId: "student-1" }) }
  });
  const principal = await service.authenticateAuthorizationHeader("Bearer signed-token");
  assert.equal(principal.studentId, "student-1");
});
