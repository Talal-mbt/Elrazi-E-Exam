import test from "node:test";
import assert from "node:assert/strict";
import { createStudentRepository } from "./student-repository.mjs";

test("repository uses parameterized identifiers and maps database records", async () => {
  let call;
  const pool = { async query(sql, params) {
    call = { sql, params };
    return { rows: [{
      student_id: "s-1", identity_status: "APPROVED", academic_status: "ACTIVE",
      course_registration_status: "REGISTERED", exam_assignment_status: "ASSIGNED",
      exam_status: "OPEN", opens_at: "2026-12-05T08:00:00Z",
      closes_at: "2026-12-05T12:00:00Z", max_attempts: 2, attempts_used: 1
    }] };
  }};
  const repository = createStudentRepository(pool);
  const record = await repository.getExamEligibilityRecord({ studentId: "s-1", examinationId: "e-1" });
  assert.deepEqual(call.params, ["s-1", "e-1"]);
  assert.match(call.sql, /WHERE s\.id = \$1/);
  assert.equal(record.attemptsUsed, 1);
  assert.equal(record.identityStatus, "APPROVED");
});

test("repository returns null for unknown student", async () => {
  const repository = createStudentRepository({ async query() { return { rows: [] }; } });
  assert.equal(await repository.getExamEligibilityRecord({ studentId: "missing", examinationId: "e-1" }), null);
});

test("repository rejects missing identifiers", async () => {
  const repository = createStudentRepository({ async query() { throw new Error("should not query"); } });
  await assert.rejects(repository.getExamEligibilityRecord({ studentId: "", examinationId: "e-1" }), /required/);
});
