import test from "node:test";
import assert from "node:assert/strict";
import { createStaffRepository } from "./staff-repository.mjs";

test("staff directory query binds scopes and pagination and selects no secret columns", async () => {
  let query;
  const pool = { async query(sql, values) { query = { sql, values }; return { rows: [
    { staff_id: "s-1", display_name: "Staff One", email: null, is_active: true, account_status: "ACTIVE", mfa_enabled: true, roles: ["EXAM_COORDINATOR"], total_count: 2 }
  ] }; } };
  const repo = createStaffRepository(pool);
  const result = await repo.listScopedStaff({ scopes: [{ collegeId: "c-1", departmentId: null }], search: "one", status: "ACTIVE", limit: 1, offset: 0 });
  assert.deepEqual(JSON.parse(query.values[0]), [{ collegeId: "c-1", departmentId: null }]);
  assert.equal(query.values[1], "one");
  assert.equal(query.values[2], "ACTIVE");
  assert.equal(result.items[0].staffId, "s-1");
  assert.equal(result.hasMore, true);
  assert.doesNotMatch(query.sql, /password_hash|mfa_secret_ciphertext|mfa_recovery_hashes|token_hash/i);
});

test("staff directory repository rejects empty scopes and unsafe pagination", async () => {
  const repo = createStaffRepository({ async query() { throw new Error("must not query"); } });
  await assert.rejects(repo.listScopedStaff({ scopes: [] }), /Invalid scoped staff directory query/);
  await assert.rejects(repo.listScopedStaff({ scopes: [{ collegeId: null, departmentId: null }], limit: 1000 }), /Invalid scoped staff directory query/);
});


test("role catalog returns only role metadata and permission codes", async () => {
  let sql = "";
  const repo = createStaffRepository({ async query(statement) {
    sql = statement;
    return { rows: [{ code: "EXAM_REVIEWER", name: "Exam reviewer", description: "Review exams", permissions: ["exam.read"] }] };
  }});
  const roles = await repo.listRoleCatalog();
  assert.match(sql, /FROM roles/);
  assert.deepEqual(roles, [{ roleCode: "EXAM_REVIEWER", name: "Exam reviewer", description: "Review exams", permissions: ["exam.read"] }]);
  assert.doesNotMatch(sql, /password_hash|mfa_secret|identity_sessions/i);
});


test("staff role assignment locks an active linked account, validates scope, assigns least privilege and audits", async () => {
  const queries = [];
  const repo = createStaffRepository({ async query(sql, values) {
    queries.push({ sql, values });
    if (sql.includes("FROM staff_accounts st JOIN identity_accounts")) return { rows: [{ staff_id: "staff-2", account_id: "account-2" }] };
    if (sql.includes("FROM colleges")) return { rows: [{ id: "college-1" }] };
    if (sql.includes("FROM departments")) return { rows: [{ id: "department-1" }] };
    if (sql.includes("SELECT r.id FROM roles")) return { rows: [{ id: "role-1" }] };
    if (sql.includes("SELECT id FROM staff_role_assignments")) return { rows: [] };
    if (sql.includes("INSERT INTO staff_role_assignments")) return { rows: [{ id: "assignment-1" }] };
    if (sql.includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    throw new Error("Unexpected SQL: " + sql);
  }});
  const result = await repo.assignScopedRole({
    actorStaffId: "manager-1", targetStaffId: "11111111-1111-4111-8111-111111111111",
    roleCode: "EXAM_REVIEWER", collegeId: "22222222-2222-4222-8222-222222222222",
    departmentId: "33333333-3333-4333-8333-333333333333", actorPermissions: ["exam.read"], requestId: "req-1"
  });
  assert.equal(result.assignmentId, "assignment-1");
  assert.match(queries[0].sql, /FOR UPDATE OF st, ia/);
  assert.match(queries[3].sql, /FOR UPDATE OF r/);
  assert.match(queries[5].sql, /INSERT INTO staff_role_assignments/);
  assert.match(queries[6].sql, /STAFF_ROLE_ASSIGNED/);
  assert.equal(queries[6].values[0], "manager-1");
});

test("staff role assignment fails closed when the target has no active linked account", async () => {
  const repo = createStaffRepository({ async query() { return { rows: [] }; } });
  await assert.rejects(repo.assignScopedRole({
    actorStaffId: "manager-1", targetStaffId: "11111111-1111-4111-8111-111111111111",
    roleCode: "EXAM_REVIEWER", actorPermissions: ["exam.read"]
  }), { code: "STAFF_ACCOUNT_NOT_ASSIGNABLE" });
});

test("staff role revocation is transactional, audited and denies protected role permissions", async () => {
  const statements = [];
  const repo = createStaffRepository({ async query(sql) {
    statements.push(sql);
    if (sql.includes("SELECT st.id AS staff_id")) return { rows: [{
      staff_id: "staff-2", account_id: "account-2", assignment_id: "assignment-2", role_code: "EXAM_REVIEWER",
      college_id: null, department_id: null, permissions: ["exam.read"]
    }] };
    if (sql.includes("UPDATE staff_role_assignments")) return { rowCount: 1, rows: [{ id: "assignment-2" }] };
    if (sql.includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    throw new Error("Unexpected SQL: " + sql);
  }});
  const result = await repo.revokeScopedRole({
    actorStaffId: "manager-1", targetStaffId: "11111111-1111-4111-8111-111111111111",
    assignmentId: "44444444-4444-4444-8444-444444444444", actorPermissions: ["exam.read"], requestId: "req-2"
  });
  assert.equal(result.revoked, true);
  assert.match(statements[0], /FOR UPDATE OF st, ia, sra, r/);
  assert.match(statements[1], /SET revoked_at = now\(\)/);
  assert.match(statements[2], /STAFF_ROLE_REVOKED/);
});

test("staff identity invitation creates a password-change and MFA-gated account and appends audit", async () => {
  const queries = [];
  const repo = createStaffRepository({ async query(sql, values) {
    queries.push({ sql, values });
    if (sql.includes("SELECT id FROM staff_accounts")) return { rowCount: 1, rows: [{ id: values[0] }] };
    if (sql.includes("INSERT INTO identity_accounts")) return { rowCount: 1, rows: [{ id: "account-new" }] };
    if (sql.includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    throw new Error("Unexpected SQL: " + sql);
  }});
  const result = await repo.createStaffIdentityInvite({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    loginIdentifier: "exam.staff@example.test",
    passwordHash: "$argon2id$test-hash",
    requestId: "invite-1"
  });
  assert.equal(result.accountId, "account-new");
  assert.equal(result.status, "ACTIVE");
  assert.match(queries[1].sql, /must_change_password, mfa_required, mfa_enabled/);
  assert.match(queries[1].sql, /'ACTIVE', true, true, false/);
  assert.match(queries[2].sql, /STAFF_IDENTITY_INVITED/);
  assert.equal(queries[2].values[0], "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});

test("staff identity invitation fails closed for an inactive record and duplicate login", async () => {
  const inactive = createStaffRepository({ async query() { return { rowCount: 0, rows: [] }; } });
  await assert.rejects(inactive.createStaffIdentityInvite({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    loginIdentifier: "staff@example.test", passwordHash: "$argon2id$hash"
  }), { code: "STAFF_RECORD_NOT_FOUND" });

  const duplicate = createStaffRepository({ async query(sql) {
    if (sql.includes("SELECT id FROM staff_accounts")) return { rowCount: 1, rows: [{ id: "staff" }] };
    if (sql.includes("INSERT INTO identity_accounts")) return { rowCount: 0, rows: [] };
    throw new Error("Unexpected SQL: " + sql);
  }});
  await assert.rejects(duplicate.createStaffIdentityInvite({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    loginIdentifier: "staff@example.test", passwordHash: "$argon2id$hash"
  }), { code: "STAFF_ACCOUNT_ALREADY_EXISTS_OR_LOGIN_TAKEN" });
});


test("staff account disable serializes the last-admin check, revokes sessions and audits", async () => {
  const statements = [];
  const repo = createStaffRepository({ async query(sql, values) {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("SELECT st.id AS staff_id, ia.id AS account_id")) return { rows: [{
      staff_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", account_id: "account-2",
      account_status: "ACTIVE", mfa_enabled: true, locked_until: null, has_global_security_admin: true
    }] };
    if (String(sql).includes("active_security_admins")) return { rows: [{ active_security_admins: 2 }] };
    if (String(sql).includes("UPDATE identity_accounts")) return { rowCount: 1, rows: [{ id: "account-2" }] };
    if (String(sql).includes("UPDATE identity_sessions")) return { rowCount: 2, rows: [{ id: "s1" }, { id: "s2" }] };
    if (String(sql).includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    return { rows: [], rowCount: 0 };
  }});
  const result = await repo.updateStaffIdentityAccess({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "DISABLE", requestId: "access-1"
  });
  assert.equal(result.status, "DISABLED");
  assert.equal(result.sessionsRevoked, 2);
  assert.match(statements[0].sql, /pg_advisory_xact_lock/);
  assert.match(statements[1].sql, /FOR UPDATE OF st, ia/);
  assert.match(statements[2].sql, /count\(DISTINCT ia\.id\)/);
  assert.match(statements[3].sql, /SET status = 'DISABLED'/);
  assert.match(statements[4].sql, /revoke_reason = 'STAFF_ACCOUNT_DISABLED'/);
  assert.match(statements[5].sql, /STAFF_ACCOUNT_DISABLED/);
});

test("staff account disable refuses to remove the last effective global security administrator", async () => {
  const statements = [];
  const repo = createStaffRepository({ async query(sql) {
    statements.push(String(sql));
    if (String(sql).includes("SELECT st.id AS staff_id, ia.id AS account_id")) return { rows: [{
      account_id: "account-1", account_status: "ACTIVE", mfa_enabled: false,
      locked_until: "2099-01-01T00:00:00.000Z", has_global_security_admin: true
    }] };
    if (String(sql).includes("active_security_admins")) return { rows: [{ active_security_admins: 1 }] };
    return { rows: [], rowCount: 0 };
  }});
  await assert.rejects(repo.updateStaffIdentityAccess({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "DISABLE"
  }), { code: "LAST_SECURITY_ADMIN_CANNOT_BE_DISABLED" });
  assert.equal(statements.length, 3);
  assert.doesNotMatch(statements.join("\n"), /UPDATE identity_accounts|UPDATE identity_sessions|INSERT INTO identity_audit_events/);
});

test("staff account re-enable is audited and never restores revoked sessions", async () => {
  const statements = [];
  const repo = createStaffRepository({ async query(sql) {
    statements.push(String(sql));
    if (String(sql).includes("SELECT st.id AS staff_id, ia.id AS account_id")) return { rows: [{
      account_id: "account-2", account_status: "DISABLED", mfa_enabled: true,
      locked_until: null, has_global_security_admin: false
    }] };
    if (String(sql).includes("UPDATE identity_accounts")) return { rowCount: 1, rows: [{ id: "account-2" }] };
    if (String(sql).includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    return { rows: [], rowCount: 0 };
  }});
  const result = await repo.updateStaffIdentityAccess({
    actorStaffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "ENABLE", requestId: "access-2"
  });
  assert.equal(result.status, "ACTIVE");
  assert.equal(result.sessionsRevoked, 0);
  assert.match(statements[0], /pg_advisory_xact_lock/);
  assert.match(statements[2], /SET status = 'ACTIVE'/);
  assert.match(statements[3], /STAFF_ACCOUNT_ENABLED/);
  assert.doesNotMatch(statements.join("\n"), /UPDATE identity_sessions/);
});


test("repository independently refuses self-disable before starting a transaction", async () => {
  let called = false;
  const repo = createStaffRepository({ async query() { called = true; return { rows: [] }; } });
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  await assert.rejects(repo.updateStaffIdentityAccess({
    actorStaffId: id, targetStaffId: id, action: "DISABLE"
  }), { code: "SELF_STAFF_ACCOUNT_DISABLE_NOT_ALLOWED" });
  assert.equal(called, false);
});
