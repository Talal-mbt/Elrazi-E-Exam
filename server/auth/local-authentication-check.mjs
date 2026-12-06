import test from "node:test";
import assert from "node:assert/strict";
import { createLocalAuthenticationService } from "./local-authentication.mjs";
import { generateTotpCode, generateRecoveryCodes } from "./totp.mjs";

const passwordHasher = {
  async hash(value) { return "hash:" + value; },
  async verify(value, encoded) { return encoded === "hash:correct-password" && value === "correct-password"; }
};
const baseAccount = {
  id: "account-1", accountType: "STUDENT", passwordHash: "hash:correct-password",
  status: "ACTIVE", studentId: "student-1", studentNumber: "000123", mustChangePassword: true
};
function repository(account = baseAccount) {
  const sessions = new Map();
  return {
    calls: [],
    async findForAuthentication(identifier) { this.calls.push(["find", identifier]); return account; },
    async recordFailedLogin(id) { this.calls.push(["failed", id]); },
    async recordSuccessfulLogin(id) { this.calls.push(["success", id]); },
    async acceptTotpStep(id, step) { this.calls.push(["totp", id, step]); return true; },
    async consumeRecoveryCode(id, hash) { this.calls.push(["recovery", id, hash]); return true; },
    async createSession(data) { this.calls.push(["create", data]); sessions.set(data.tokenHash.toString("hex"), { id:"session-1", accountId:"account-1", mustChangePassword:true, csrfTokenHash:data.csrfTokenHash, authLevel:data.authLevel, idleExpiresAt:data.idleExpiresAt, absoluteExpiresAt:data.absoluteExpiresAt, accountStatus:"ACTIVE", principal:{type:"STUDENT",studentId:"student-1"} }); return {id:"session-1"}; },
    async findActiveSession(hash) { return sessions.get(hash.toString("hex")) ?? null; },
    async touchSession(id, expiry) { this.calls.push(["touch", id, expiry]); return true; },
    async revokeSession(hash, reason) { this.calls.push(["revoke", hash, reason]); return true; },
    async findForPasswordChange(sessionId) { this.calls.push(["find-password", sessionId]); return account; },
    async changePassword(data) { this.calls.push(["change-password", data]); return true; },
    enrollmentChallenge: null,
    async createMfaEnrollmentChallenge(data) { this.enrollmentChallenge = data; this.calls.push(["enroll-create", data]); return { id: "challenge-1", expiresAt: data.expiresAt }; },
    async findMfaEnrollmentChallenge({ accountId, challengeHash }) {
      this.calls.push(["enroll-find", accountId, challengeHash]);
      if (!this.enrollmentChallenge || !this.enrollmentChallenge.challengeHash.equals(challengeHash)) return null;
      return { pendingSecretCiphertext: this.enrollmentChallenge.pendingSecretCiphertext, pendingSecretNonce: this.enrollmentChallenge.pendingSecretNonce, pendingSecretKeyVersion: this.enrollmentChallenge.pendingSecretKeyVersion };
    },
    async recordMfaEnrollmentFailure(data) { this.calls.push(["enroll-failed", data]); return true; },
    async completeMfaEnrollment(data) { this.calls.push(["enroll-complete", data]); return true; }
  };
}

test("student local login creates opaque server-side session credentials", async () => {
  const repo = repository();
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, clock: () => 1_800_000_000_000 });
  const result = await service.login({ identifier: "  STUDENT@ELRAZI.EDU.SD ", password: "correct-password" });
  assert.equal(result.principal.studentNumber, "000123");
  assert.equal(result.authLevel, "PASSWORD");
  assert.match(result.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(result.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(result.mustChangePassword, true);
  assert.equal(repo.calls[0][1], "student@elrazi.edu.sd");
});

test("unknown identifiers execute the dummy Argon2 verification path", async () => {
  let verifies = 0;
  const hasher = { async hash(v) { return "dummy:" + v; }, async verify() { verifies += 1; return false; } };
  const repo = repository(null);
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher: hasher });
  await assert.rejects(service.login({ identifier: "missing", password: "anything" }), { code: "INVALID_CREDENTIALS" });
  assert.equal(verifies, 1);
});

test("invalid password increments failure counter and returns generic error", async () => {
  const repo = repository();
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher });
  await assert.rejects(service.login({ identifier: "student", password: "wrong-password" }), { code: "INVALID_CREDENTIALS" });
  assert.ok(repo.calls.some(([name]) => name === "failed"));
});

test("staff login requires an encrypted TOTP secret and rejects replayed steps", async () => {
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const account = {
    ...baseAccount, accountType: "STAFF", studentId: null, studentNumber: null, staffId: "staff-1", staffActive: true,
    mfaEnabled: true, mfaSecretCiphertext: Buffer.from("cipher"), mfaSecretNonce: Buffer.alloc(12),
    mfaSecretKeyVersion: "kms-v1", mfaLastAcceptedStep: null, mfaRecoveryHashes: []
  };
  const repo = repository(account);
  let accepted = false;
  repo.acceptTotpStep = async () => { if (accepted) return false; accepted = true; return true; };
  const now = 1_800_000_000_000;
  const encryptionProvider = { async decrypt(envelope, context) {
    assert.equal(envelope.keyVersion, "kms-v1");
    assert.equal(context.mappingVersion, "account:account-1");
    return secret;
  }};
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, encryptionProvider, clock: () => now });
  const code = generateTotpCode(secret, { timestamp: now });
  const result = await service.login({ identifier: "staff", password: "correct-password", totpCode: code });
  assert.equal(result.authLevel, "MFA");
  await assert.rejects(service.login({ identifier: "staff", password: "correct-password", totpCode: code }), { code: "MFA_INVALID_OR_REPLAYED" });
});

test("invalid staff TOTP and recovery attempts increment the persistent account lockout counter", async () => {
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const account = {
    ...baseAccount, accountType: "STAFF", studentId: null, studentNumber: null, staffId: "staff-1", staffActive: true,
    mfaEnabled: true, mfaSecretCiphertext: Buffer.from("cipher"), mfaSecretNonce: Buffer.alloc(12),
    mfaSecretKeyVersion: "kms-v1", mfaLastAcceptedStep: null, mfaRecoveryHashes: []
  };
  const repo = repository(account);
  const encryptionProvider = { async decrypt() { return secret; } };
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, encryptionProvider, clock: () => 1_800_000_000_000 });
  await assert.rejects(service.login({ identifier: "staff", password: "correct-password", totpCode: "000000" }), { code: "MFA_INVALID_OR_REPLAYED" });
  assert.equal(repo.calls.filter(([name]) => name === "failed").length, 1);

  await assert.rejects(service.login({ identifier: "staff", password: "correct-password", recoveryCode: "NOT-A-RECOVERY-CODE" }), { code: "MFA_INVALID_OR_REPLAYED" });
  assert.equal(repo.calls.filter(([name]) => name === "failed").length, 2);
});

test("staff recovery codes are verified and consumed once", async () => {
  const { recoveryCodes, recoveryHashes } = generateRecoveryCodes();
  const account = {
    ...baseAccount, accountType: "STAFF", studentId: null, studentNumber: null, staffId: "staff-1", staffActive: true,
    mfaEnabled: true, mfaSecretCiphertext: Buffer.from("cipher"), mfaSecretNonce: Buffer.alloc(12),
    mfaSecretKeyVersion: "kms-v1", mfaLastAcceptedStep: null, mfaRecoveryHashes: recoveryHashes
  };
  const repo = repository(account);
  const encryptionProvider = { async decrypt() { return "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"; } };
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, encryptionProvider });
  const result = await service.login({ identifier: "staff", password: "correct-password", recoveryCode: recoveryCodes[0] });
  assert.equal(result.authLevel, "MFA");
  assert.ok(repo.calls.some(([name, , hash]) => name === "recovery" && hash === recoveryHashes[0]));
});


test("staff without MFA receives a restricted enrollment session and can complete TOTP enrollment once", async () => {
  const account = {
    ...baseAccount, accountType: "STAFF", studentId: null, studentNumber: null,
    staffId: "staff-1", staffActive: true, displayName: "Exam Officer",
    assignments: [{ roleCode: "EXAM_ADMIN", isActive: true, permissions: ["exam.create"] }],
    mfaEnabled: false, mfaSecretCiphertext: null, mfaSecretNonce: null,
    mfaSecretKeyVersion: null, mfaLastAcceptedStep: null, mfaRecoveryHashes: []
  };
  const repo = repository(account);
  const now = 1_800_000_000_000;
  const encryptionProvider = {
    async encrypt(secret) { return { ciphertext: Buffer.from(secret, "utf8"), nonce: Buffer.alloc(12, 1), keyVersion: "kms-v1" }; },
    async decrypt(envelope) { return envelope.ciphertext.toString("utf8"); }
  };
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, encryptionProvider, clock: () => now });
  const login = await service.login({ identifier: "staff", password: "correct-password" });
  assert.equal(login.authLevel, "ENROLLMENT");
  assert.deepEqual(login.principal.assignments, []);

  const enrollment = await service.startMfaEnrollment({
    sessionId: login.sessionId, accountId: account.id, principal: login.principal, authLevel: login.authLevel
  });
  assert.match(enrollment.provisioningUri, /^otpauth:\/\/totp\//);
  assert.equal(enrollment.secret.length > 20, true);
  const code = generateTotpCode(enrollment.secret, { timestamp: now });
  const verified = await service.verifyMfaEnrollment({
    sessionId: login.sessionId, accountId: account.id, principal: login.principal,
    authLevel: login.authLevel, challengeToken: enrollment.challengeToken, code, requestId: "test-request"
  });
  assert.equal(verified.enrolled, true);
  assert.equal(verified.recoveryCodes.length, 10);
  assert.ok(repo.calls.some(([name]) => name === "enroll-complete"));
});

test("invalid MFA enrollment code consumes an attempt and increments account lockout", async () => {
  const account = {
    ...baseAccount, accountType: "STAFF", studentId: null, studentNumber: null,
    staffId: "staff-1", staffActive: true, displayName: "Exam Officer",
    mfaEnabled: false, mfaSecretCiphertext: null, mfaSecretNonce: null,
    mfaSecretKeyVersion: null, mfaLastAcceptedStep: null, mfaRecoveryHashes: []
  };
  const repo = repository(account);
  const now = 1_800_000_000_000;
  const encryptionProvider = {
    async encrypt(secret) { return { ciphertext: Buffer.from(secret), nonce: Buffer.alloc(12, 1), keyVersion: "kms-v1" }; },
    async decrypt(envelope) { return envelope.ciphertext.toString(); }
  };
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher, encryptionProvider, clock: () => now });
  const login = await service.login({ identifier: "staff", password: "correct-password" });
  const enrollment = await service.startMfaEnrollment({ sessionId: login.sessionId, accountId: account.id, principal: login.principal, authLevel: login.authLevel });
  await assert.rejects(service.verifyMfaEnrollment({
    sessionId: login.sessionId, accountId: account.id, principal: login.principal,
    authLevel: login.authLevel, challengeToken: enrollment.challengeToken, code: "000000"
  }), { code: "MFA_INVALID_OR_REPLAYED" });
  assert.ok(repo.calls.some(([name]) => name === "enroll-failed"));
  assert.equal(repo.calls.filter(([name]) => name === "failed").length, 1);
});

test("inactive and unlinked accounts never receive a session", async () => {
  const repo = repository({ ...baseAccount, status: "DISABLED" });
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher });
  await assert.rejects(service.login({ identifier: "student", password: "correct-password" }), { code: "INVALID_CREDENTIALS" });
  assert.equal(repo.calls.some(([name]) => name === "create"), false);
});

test("first-login password change updates the hash through the repository", async () => {
  const repo = repository();
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher });
  const result = await service.changePassword({ sessionId: "session-1", currentPassword: "correct-password", newPassword: "a-new-strong-password" });
  assert.deepEqual(result, { changed: true, mustChangePassword: false });
  const change = repo.calls.find(([name]) => name === "change-password");
  assert.equal(change[1].accountId, "account-1");
  assert.equal(change[1].passwordHash, "hash:a-new-strong-password");
});

test("cookie sessions require matching CSRF cookie and request header on writes", async () => {
  const repo = repository();
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher });
  const login = await service.login({ identifier: "student", password: "correct-password" });
  const request = {
    method: "POST",
    headers: {
      cookie: "elrazi_session=" + login.sessionToken + "; elrazi_csrf=" + login.csrfToken,
      "x-csrf-token": login.csrfToken
    }
  };
  const authenticated = await service.authenticateRequest(request);
  assert.equal(authenticated.principal.studentId, "student-1");
  await assert.rejects(service.authenticateRequest({
    method: "POST",
    headers: { cookie: "elrazi_session=" + login.sessionToken + "; elrazi_csrf=" + login.csrfToken }
  }), { code: "CSRF_VALIDATION_FAILED" });
});

test("duplicate session cookies are rejected rather than ambiguously selected", async () => {
  const repo = repository();
  const service = createLocalAuthenticationService({ identityRepository: repo, passwordHasher });
  const login = await service.login({ identifier: "student", password: "correct-password" });
  await assert.rejects(service.authenticateRequest({
    method: "GET",
    headers: { cookie: "elrazi_session=" + login.sessionToken + "; elrazi_session=" + login.sessionToken }
  }), { code: "AUTHENTICATION_REQUIRED" });
});
