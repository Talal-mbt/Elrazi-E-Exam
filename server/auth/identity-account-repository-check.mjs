import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityAccountRepository } from "./identity-account-repository.mjs";

const assignment = {
  roleCode: "EXAM_ADMIN",
  isActive: true,
  collegeId: null,
  departmentId: null,
  permissions: ["exam.create", "question.read"]
};

test("authentication lookup returns only non-revoked staff assignments as active grants", async () => {
  let sql = "";
  const pool = {
    async query(statement) {
      sql = statement;
      return { rows: [{
        id: "account-1", account_type: "STAFF", login_identifier: "admin",
        password_hash: "argon2id-hash", status: "ACTIVE", must_change_password: false,
        failed_login_count: 0, locked_until: null, mfa_enabled: true,
        mfa_secret_ciphertext: Buffer.from("cipher"), mfa_secret_nonce: Buffer.alloc(12),
        mfa_secret_key_version: "kms-v1", mfa_last_accepted_step: null,
        mfa_recovery_hashes: [], student_id: null, student_number: null,
        academic_status: null, staff_id: "staff-1", display_name: "Exam Administrator",
        staff_is_active: true, assignments: [assignment]
      }] };
    }
  };
  const repository = createIdentityAccountRepository(pool);
  const account = await repository.findForAuthentication("admin");
  assert.match(sql, /sra\.revoked_at IS NULL/);
  assert.match(sql, /'isActive', true/);
  assert.equal(account.principal.assignments[0].isActive, true);
  assert.deepEqual(account.principal.assignments[0].permissions, ["exam.create", "question.read"]);
});

test("session restoration preserves active status for the same scoped permission assignments", async () => {
  let sql = "";
  const pool = {
    async query(statement) {
      sql = statement;
      return { rows: [{
        session_id: "session-1", account_id: "account-1", auth_level: "MFA",
        csrf_token_hash: Buffer.alloc(32), idle_expires_at: new Date(Date.now() + 60_000),
        absolute_expires_at: new Date(Date.now() + 360_000), revoked_at: null,
        account_status: "ACTIVE", must_change_password: false, account_type: "STAFF",
        student_id: null, student_number: null, academic_status: null, staff_id: "staff-1",
        display_name: "Exam Administrator", staff_is_active: true, assignments: [assignment]
      }] };
    }
  };
  const repository = createIdentityAccountRepository(pool);
  const session = await repository.findActiveSession(Buffer.alloc(32));
  assert.match(sql, /sra\.revoked_at IS NULL/);
  assert.match(sql, /'isActive', true/);
  assert.equal(session.principal.assignments[0].isActive, true);
});
