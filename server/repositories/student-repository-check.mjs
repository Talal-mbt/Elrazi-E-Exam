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

test("student detail query enforces staff scope and returns only academic metadata", async () => {
  const calls = [];
  const repository = createStudentRepository({ async query(sql, params) {
    calls.push({ sql: String(sql), params });
    if (String(sql).includes("FROM students s")) return { rows: [{
      student_id: "00000000-0000-0000-0000-000000000001", student_number: "ELZ-1001",
      academic_status: "ACTIVE", current_academic_year: 3, admitted_on: "2024-09-01",
      registration_method: "BULK", cohort_code: "MED-2024", cohort_name: "Medicine 2024",
      programme_name: "Medicine", department_name: "Clinical Sciences", college_name: "Medicine",
      college_id: "college-1", department_id: "department-1", identity_status: "APPROVED"
    }] };
    if (String(sql).includes("FROM course_registrations")) return { rows: [{
      course_code: "MED301", course_name: "Clinical Medicine", academic_year_level: 3,
      semester_name: "Semester 1", academic_year: "2026/2027", status: "REGISTERED",
      registered_at: "2026-10-01T00:00:00Z"
    }] };
    return { rows: [{ event_type: "PROMOTED", effective_on: "2026-09-01",
      previous_year_level: 2, new_year_level: 3, previous_status: "ACTIVE",
      new_status: "ACTIVE", reason_code: "PASSED", recorded_at: "2026-09-01T00:00:00Z" }] };
  }});
  const record = await repository.getScopedStudentRecord({
    staffId: "staff-1", studentId: "00000000-0000-0000-0000-000000000001"
  });
  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /perm.code = 'student.read'/);
  assert.deepEqual(calls[0].params, ["staff-1", "00000000-0000-0000-0000-000000000001"]);
  assert.equal(record.studentNumber, "ELZ-1001");
  assert.equal(record.registrations[0].courseCode, "MED301");
  assert.equal(record.events[0].eventType, "PROMOTED");
  assert.equal("nationalId" in record, false);
});

test("student detail repository rejects malformed identifiers without querying", async () => {
  const repository = createStudentRepository({ async query() { throw new Error("must not query"); } });
  await assert.rejects(repository.getScopedStudentRecord({ staffId: "staff-1", studentId: "not-a-uuid" }), /Invalid scoped student record identifiers/);
});

function lifecyclePool({ currentStatus = "ACTIVE", currentYear = 2, identityVerified = "2024-09-01", progress = { required: 3, completed: 3 }, outstanding = 0 } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const text = String(sql); calls.push({ sql: text, params });
      if (text.includes("SELECT s.id, s.student_number")) return { rows: [{
        id: "00000000-0000-0000-0000-000000000001", student_number: "ELZ-1001",
        academic_status: currentStatus, current_academic_year: currentYear,
        cohort_id: "00000000-0000-0000-0000-000000000002",
        identity_verified_at: identityVerified, programme_id: "programme-1",
        curriculum_id: "curriculum-1", duration_years: 5,
        college_id: "college-1", department_id: "department-1"
      }] };
      if (text.includes("SELECT COUNT(*)::integer AS required")) return { rows: [progress] };
      if (text.includes("SELECT COUNT(*)::integer AS total")) return { rows: [{ total: outstanding }] };
      if (text.includes("INSERT INTO student_academic_events")) return { rows: [{
        id: "event-1", event_type: params[1], effective_on: params[2],
        previous_year_level: params[5], new_year_level: params[6],
        previous_status: params[7], new_status: params[8],
        reason_code: params[9], recorded_at: "2026-12-06T00:00:00Z"
      }] };
      return { rows: [] };
    },
    release() {}
  };
  return { calls, pool: { query: client.query.bind(client), connect: async () => client } };
}

test("student freeze is transactional, updates status and records an immutable lifecycle event", async () => {
  const fake = lifecyclePool();
  const repository = createStudentRepository(fake.pool);
  const result = await repository.applyLifecycleEvent({
    staffId: "staff-1", studentId: "00000000-0000-0000-0000-000000000001",
    eventType: "FROZEN", effectiveOn: "2026-12-06",
    reasonCode: "APPROVED_LEAVE", reason: "Approved leave of absence"
  });
  assert.equal(result.academicStatus, "SUSPENDED");
  assert.ok(fake.calls.some(call => call.sql.includes("UPDATE students") && call.params[1] === "SUSPENDED"));
  assert.ok(fake.calls.some(call => call.sql.includes("INSERT INTO student_academic_events")));
  assert.ok(fake.calls.some(call => call.sql.includes("STUDENT_LIFECYCLE_EVENT_RECORDED")));
  assert.ok(fake.calls.some(call => call.sql === "COMMIT"));
});

test("student promotion requires all core courses in the current year to be completed", async () => {
  const fake = lifecyclePool({ progress: { required: 3, completed: 3 } });
  const repository = createStudentRepository(fake.pool);
  const result = await repository.applyLifecycleEvent({
    staffId: "staff-1", studentId: "00000000-0000-0000-0000-000000000001",
    eventType: "PROMOTED", effectiveOn: "2026-12-06",
    reasonCode: "YEAR_COMPLETED", reason: "All core course requirements completed"
  });
  assert.equal(result.academicYearLevel, 3);
  assert.ok(fake.calls.some(call => call.sql.includes("courses course")));
});

test("student promotion is rejected when curriculum requirements are incomplete", async () => {
  const fake = lifecyclePool({ progress: { required: 3, completed: 2 } });
  const repository = createStudentRepository(fake.pool);
  await assert.rejects(repository.applyLifecycleEvent({
    staffId: "staff-1", studentId: "00000000-0000-0000-0000-000000000001",
    eventType: "PROMOTED", effectiveOn: "2026-12-06",
    reasonCode: "YEAR_COMPLETED", reason: "Attempted promotion with incomplete courses"
  }), { code: "CURRICULUM_REQUIREMENTS_INCOMPLETE" });
  assert.ok(fake.calls.some(call => call.sql === "ROLLBACK"));
});

test("student admission is blocked until identity verification is complete", async () => {
  const fake = lifecyclePool({ currentStatus: "PENDING", currentYear: null, identityVerified: null });
  const repository = createStudentRepository(fake.pool);
  await assert.rejects(repository.applyLifecycleEvent({
    staffId: "staff-1", studentId: "00000000-0000-0000-0000-000000000001",
    eventType: "ADMITTED", effectiveOn: "2026-12-06",
    reasonCode: "ADMISSION_APPROVED", reason: "Admission committee approval"
  }), { code: "STUDENT_ADMISSION_REQUIREMENTS_NOT_MET" });
});
