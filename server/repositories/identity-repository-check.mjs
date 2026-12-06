import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityRepository } from "./identity-repository.mjs";

function poolFor({ status = "IN_REVIEW", studentId = "s-1", caseExists = true } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("SELECT ic.id, COALESCE(ic.student_id, s.id) AS student_id, ic.status")) {
        return { rows: caseExists ? [{ id: "case-1", student_id: studentId, status }] : [] };
      }
      if (sql.includes("UPDATE identity_enrollment_cases")) {
        return { rows: [{ id: "case-1", student_id: params[2], status: params[1], evidence_deletion_status: params[1] === "APPROVED" ? "QUEUED" : "NOT_READY" }] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { calls, async connect() { return client; } };
}

test("approval links student, queues evidence deletion and writes review history", async () => {
  const pool = poolFor();
  const repository = createIdentityRepository(pool);
  const result = await repository.decideCase({
    caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED",
    reviewerId: "staff-1", studentId: "s-1"
  });
  assert.equal(result.status, "APPROVED");
  assert.equal(result.evidence_deletion_status, "QUEUED");
  assert.ok(pool.calls.some(call => call.sql.includes("UPDATE student_identity_profiles")));
  assert.ok(pool.calls.some(call => call.sql.includes("INSERT INTO identity_review_events")));
  assert.ok(pool.calls.some(call => call.sql === "COMMIT"));
});

test("rejection requires a reason and rolls back on invalid decisions", async () => {
  const pool = poolFor();
  const repository = createIdentityRepository(pool);
  await assert.rejects(repository.decideCase({
    caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "REJECTED",
    reviewerId: "staff-1", reason: "no"
  }), error => error.code === "DECISION_REASON_REQUIRED");
  assert.ok(pool.calls.some(call => call.sql === "ROLLBACK"));
});

test("prevents stale concurrent review decisions", async () => {
  const pool = poolFor({ status: "APPROVED" });
  const repository = createIdentityRepository(pool);
  await assert.rejects(repository.decideCase({
    caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "REJECTED",
    reviewerId: "staff-1", reason: "review changed"
  }), error => error.code === "IDENTITY_CASE_STATE_CONFLICT");
});

test("returns not found for an unknown identity case", async () => {
  const pool = poolFor({ caseExists: false });
  const repository = createIdentityRepository(pool);
  await assert.rejects(repository.decideCase({
    caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED",
    reviewerId: "staff-1", studentId: "s-1"
  }), error => error.code === "IDENTITY_CASE_NOT_FOUND");
});


test("identity review queue is permission-scoped and returns metadata only", async () => {
  let querySeen;
  const pool = { async connect() { return { query: async () => ({ rows: [] }), release() {} }; }, async query(sql, params) {
    querySeen = { sql, params };
    return { rows: [
      { case_id: "case-1", student_number: "ELZ-001", status: "PENDING", submitted_at: new Date("2026-12-01T10:00:00Z"), college_id: "college-1", department_id: "department-1" },
      { case_id: "case-2", student_number: "ELZ-002", status: "IN_REVIEW", submitted_at: new Date("2026-12-02T10:00:00Z"), college_id: "college-1", department_id: "department-1" }
    ] };
  }};
  const repository = createIdentityRepository(pool);
  const result = await repository.listReviewQueue({ staffId: "staff-1", limit: 1, offset: 0 });
  assert.match(querySeen.sql, /perm.code = 'identity\\.case\\.review'/);
  assert.match(querySeen.sql, /sra\\.revoked_at IS NULL/);
  assert.deepEqual(querySeen.params, ["staff-1", 2, 0]);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].caseId, "case-1");
  assert.equal(result.hasMore, true);
  assert.equal("private_object_key" in result.items[0], false);
});

test("identity review queue rejects invalid pagination and staff identifiers", async () => {
  const repository = createIdentityRepository({ query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) });
  await assert.rejects(repository.listReviewQueue({ staffId: "", limit: 25, offset: 0 }), /Invalid identity review queue query/);
  await assert.rejects(repository.listReviewQueue({ staffId: "staff-1", limit: 500, offset: 0 }), /Invalid identity review queue query/);
});
