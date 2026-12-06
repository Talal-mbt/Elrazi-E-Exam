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
