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


test("student directory query is permission-scoped, searchable and paginated", async () => {
  let call;
  const repository = createStudentRepository({ async query(sql, params) {
    call = { sql, params };
    return { rows: [{
      student_id: "student-1", student_number: "ELZ-1001", academic_status: "ACTIVE",
      current_academic_year: 3, cohort_code: "MED-2024", cohort_name: "Medicine 2024",
      programme_name: "Medicine", department_name: "Clinical Sciences", college_name: "Medicine",
      college_id: "college-1", department_id: "department-1"
    }, {
      student_id: "student-2", student_number: "ELZ-1002", academic_status: "ACTIVE",
      current_academic_year: 2, cohort_code: "MED-2025", cohort_name: "Medicine 2025",
      programme_name: "Medicine", department_name: "Clinical Sciences", college_name: "Medicine",
      college_id: "college-1", department_id: "department-1"
    }] };
  }});
  const result = await repository.listScopedStudents({
    staffId: "staff-1", search: "ELZ-100", status: "ACTIVE", limit: 1, offset: 0
  });
  assert.match(call.sql, /perm\.code = 'student\.read'/);
  assert.match(call.sql, /sra\.revoked_at IS NULL/);
  assert.deepEqual(call.params, ["staff-1", "ELZ-100", "ACTIVE", 2, 0]);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].studentNumber, "ELZ-1001");
  assert.equal(result.items[0].collegeId, "college-1");
  assert.equal(result.hasMore, true);
});

test("student directory rejects malformed filters and pagination", async () => {
  const repository = createStudentRepository({ async query() { throw new Error("should not query"); } });
  await assert.rejects(repository.listScopedStudents({ staffId: "staff-1", status: "INVALID" }), /Invalid scoped student directory query/);
  await assert.rejects(repository.listScopedStudents({ staffId: "staff-1", limit: 1000 }), /Invalid scoped student directory query/);
});
