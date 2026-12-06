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
