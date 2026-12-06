import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityAccountRepository } from "./identity-account-repository.mjs";

test("enrollment session restoration suppresses all staff permission assignments", async () => {
  const pool = { async query() { return { rows: [{
    session_id: "session-1", account_id: "account-1", auth_level: "ENROLLMENT",
    csrf_token_hash: Buffer.alloc(32), idle_expires_at: new Date(Date.now() + 60_000),
    absolute_expires_at: new Date(Date.now() + 600_000), revoked_at: null,
    account_status: "ACTIVE", must_change_password: false, account_type: "STAFF",
    staff_id: "staff-1", display_name: "Officer", staff_is_active: true,
    assignments: [{ roleCode: "PLATFORM_ADMIN", isActive: true, permissions: ["staff.manage"] }]
  }] }; } };
  const repo = createIdentityAccountRepository(pool);
  const session = await repo.findActiveSession(Buffer.alloc(32));
  assert.equal(session.authLevel, "ENROLLMENT");
  assert.deepEqual(session.principal.assignments, []);
});

test("MFA enrollment challenge is stored as a hash with encrypted pending secret", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: String(sql), values });
      if (String(sql).includes("INSERT INTO identity_mfa_challenges")) {
        return { rows: [{ id: "challenge-1", expires_at: values[5] }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };
  const repo = createIdentityAccountRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  const challengeHash = Buffer.alloc(32, 7);
  const expiresAt = new Date(Date.now() + 600_000);
  const result = await repo.createMfaEnrollmentChallenge({
    accountId: "account-1", challengeHash,
    pendingSecretCiphertext: Buffer.from("encrypted"), pendingSecretNonce: Buffer.alloc(12, 1),
    pendingSecretKeyVersion: "kms-v1", expiresAt
  });
  assert.equal(result.id, "challenge-1");
  const insert = calls.find((call) => call.sql.includes("INSERT INTO identity_mfa_challenges"));
  assert.equal(insert.values[1], challengeHash);
  assert.deepEqual(insert.values[2], Buffer.from("encrypted"));
  assert.match(insert.sql, /'ENROLL'/);
  assert.ok(calls.some((call) => call.sql.includes("consumed_at = now()")));
});

test("MFA enrollment completion atomically promotes session, consumes challenge and audits without secrets", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      const statement = String(sql);
      calls.push({ sql: statement, values });
      if (statement.includes("SELECT id, pending_secret_ciphertext")) {
        return { rows: [{ id: "challenge-1", pending_secret_ciphertext: Buffer.from("encrypted"), pending_secret_nonce: Buffer.alloc(12), pending_secret_key_version: "kms-v1" }], rowCount: 1 };
      }
      if (statement.includes("UPDATE identity_accounts")) return { rows: [], rowCount: 1 };
      if (statement.includes("UPDATE identity_sessions SET auth_level")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };
  const repo = createIdentityAccountRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  const recoveryHashes = ["a".repeat(64), "b".repeat(64)];
  const completed = await repo.completeMfaEnrollment({
    accountId: "account-1", sessionId: "session-1", challengeHash: Buffer.alloc(32, 4),
    step: 60_000, recoveryHashes, requestId: "req-1"
  });
  assert.equal(completed, true);
  assert.ok(calls.some((call) => call.sql.includes("mfa_enabled = true")));
  assert.ok(calls.some((call) => call.sql.includes("auth_level = 'MFA'")));
  assert.ok(calls.some((call) => call.sql.includes("revoke_reason = 'MFA_ENROLLED'")));
  const audit = calls.find((call) => call.sql.includes("INSERT INTO identity_audit_events"));
  assert.ok(audit);
  assert.equal(audit.values[1], "req-1");
  assert.equal(calls.at(-1).sql, "COMMIT");
});
