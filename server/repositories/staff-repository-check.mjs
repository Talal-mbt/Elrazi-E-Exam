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


test("staff account repository atomically provisions a scoped identity and audits without storing plaintext credentials", async () => {
  const statements = [];
  const staffId = "11111111-1111-4111-8111-111111111111";
  const accountId = "22222222-2222-4222-8222-222222222222";
  const assignmentId = "33333333-3333-4333-8333-333333333333";
  const repo = createStaffRepository({ async query(sql, values = []) {
    statements.push({ sql, values });
    if (sql.includes("SELECT r.id FROM roles r")) return { rows: [{ id: "role-1" }] };
    if (sql.includes("INSERT INTO identity_accounts")) return { rows: [{ id: accountId }] };
    if (sql.includes("INSERT INTO staff_role_assignments")) return { rows: [{ id: assignmentId }] };
    if (sql.includes("INSERT INTO identity_audit_events")) return { rowCount: 1, rows: [] };
    return { rowCount: 1, rows: [] };
  }});
  const result = await repo.createStaffAccount({
    actorStaffId: "99999999-9999-4999-8999-999999999999",
    displayName: "New Staff", email: "new@example.test", loginIdentifier: "NEW.STAFF",
    passwordHash: "$argon2id$secure-test-hash", roleCode: "EXAM_REVIEWER",
    collegeId: null, departmentId: null,
    actorPermissions: ["staff.manage", "staff.roles.manage", "exam.read"], requestId: "request-1"
  });
  assert.equal(result.accountId, accountId);
  assert.equal(result.assignmentId, assignmentId);
  assert.equal(result.roleCode, "EXAM_REVIEWER");
  assert.equal(statements.length, 5);
  assert.match(statements[0].sql, /NOT EXISTS[\s\S]*ANY\(\$2::text\[\]\)/);
  assert.match(statements[1].sql, /INSERT INTO staff_accounts/);
  assert.equal(statements[1].values[0], result.staffId);
  assert.match(statements[2].sql, /must_change_password, mfa_required, mfa_enabled/);
  assert.match(statements[2].sql, /'ACTIVE', true, true, false/);
  assert.equal(statements[2].values[1], "$argon2id$secure-test-hash");
  assert.doesNotMatch(statements.map(item => JSON.stringify(item.values)).join(" "), /temporary-password/i);
  assert.match(statements[3].sql, /INSERT INTO staff_role_assignments/);
  assert.match(statements[4].sql, /STAFF_ACCOUNT_PROVISIONED/);
  assert.match(statements[4].sql, /'roleCode', \$4::text/);
  assert.equal(statements[4].values[0], "99999999-9999-4999-8999-999999999999");
});

test("staff account repository refuses a protected role before creating staff records", async () => {
  let writes = 0;
  const repo = createStaffRepository({ async query(sql) {
    if (sql.includes("SELECT r.id FROM roles r")) return { rows: [] };
    if (sql.includes("INSERT INTO")) writes++;
    return { rows: [] };
  }});
  await assert.rejects(repo.createStaffAccount({
    actorStaffId: "99999999-9999-4999-8999-999999999999",
    displayName: "New Staff", email: null, loginIdentifier: "staff1",
    passwordHash: "$argon2id$secure-test-hash", roleCode: "ELRAZI_SECURITY_ADMIN",
    collegeId: null, departmentId: null, actorPermissions: ["security.admin"]
  }), { code: "STAFF_ROLE_NOT_ASSIGNABLE" });
  assert.equal(writes, 0);
});
