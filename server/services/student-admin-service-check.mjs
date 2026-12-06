import test from "node:test";
import assert from "node:assert/strict";
import { createStudentAdminService } from "./student-admin-service.mjs";

const principal = {
  type: "STAFF", staffId: "staff-1",
  assignments: [{ isActive: true, collegeId: "college-1", departmentId: null, permissions: ["student.read"] }]
};

test("student directory service authorizes staff and strips internal scope fields", async () => {
  let input;
  const service = createStudentAdminService({ studentRepository: {
    async listScopedStudents(value) {
      input = value;
      return { limit: 25, offset: 0, hasMore: false, items: [
        { studentId: "student-1", studentNumber: "ELZ-1001", academicStatus: "ACTIVE", collegeName: "Medicine", collegeId: "college-1", departmentId: "department-1" },
        { studentId: "student-2", studentNumber: "ELZ-2001", academicStatus: "ACTIVE", collegeName: "Dentistry", collegeId: "college-2", departmentId: "department-2" }
      ] };
    }
  }});
  const result = await service.list({ principal, search: " ELZ- ", status: "ACTIVE" });
  assert.equal(input.staffId, "staff-1");
  assert.equal(input.search, "ELZ-");
  assert.deepEqual(result.items.map(row => row.studentId), ["student-1"]);
  assert.equal("collegeId" in result.items[0], false);
});

test("student directory denies anonymous and out-of-scope access", async () => {
  const service = createStudentAdminService({ studentRepository: {
    async listScopedStudents() {
      return { limit: 25, offset: 0, hasMore: false, items: [
        { studentId: "student-2", studentNumber: "ELZ-2001", academicStatus: "ACTIVE", collegeId: "college-2", departmentId: "department-2" }
      ] };
    }
  }});
  await assert.rejects(service.list({ principal: null }), { code: "AUTHENTICATION_REQUIRED" });
  const result = await service.list({ principal });
  assert.equal(result.items.length, 0);
});

test("student directory validates filters and pagination", async () => {
  const service = createStudentAdminService({ studentRepository: { async listScopedStudents() { return { items: [], hasMore: false }; } } });
  await assert.rejects(service.list({ principal, status: "UNKNOWN" }), { code: "INVALID_STUDENT_DIRECTORY_QUERY" });
  await assert.rejects(service.list({ principal, offset: -1 }), { code: "INVALID_STUDENT_DIRECTORY_QUERY" });
});

test("student detail service requires scoped student.read and strips internal scope", async () => {
  const service = createStudentAdminService({ studentRepository: {
    async listScopedStudents() { return { items: [], hasMore: false }; },
    async getScopedStudentRecord(input) {
      assert.equal(input.staffId, "staff-1");
      return { studentId: "student-1", studentNumber: "ELZ-1001",
        collegeId: "college-1", departmentId: "department-1",
        registrations: [], events: [] };
    }
  }});
  const record = await service.getRecord({ principal,
    studentId: "00000000-0000-0000-0000-000000000001" });
  assert.equal(record.studentNumber, "ELZ-1001");
  assert.equal("collegeId" in record, false);
  await assert.rejects(service.getRecord({ principal: { ...principal, assignments: [] },
    studentId: "00000000-0000-0000-0000-000000000001" }), { code: "STUDENT_RECORD_NOT_FOUND" });
});

test("student detail service rejects malformed identifiers and anonymous callers", async () => {
  const service = createStudentAdminService({ studentRepository: {
    async listScopedStudents() { return { items: [], hasMore: false }; },
    async getScopedStudentRecord() { throw new Error("must not query"); }
  }});
  await assert.rejects(service.getRecord({ principal: null, studentId: "bad" }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(service.getRecord({ principal, studentId: "bad" }), { code: "INVALID_STUDENT_ID" });
});
