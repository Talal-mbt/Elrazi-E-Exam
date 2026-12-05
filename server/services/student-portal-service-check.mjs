import test from "node:test";
import assert from "node:assert/strict";
import { createStudentPortalService } from "./student-portal-service.mjs";

test("student portal rejects staff and anonymous principals", async () => {
  const service = createStudentPortalService({ academicRepository: { getStudentAcademicProfile: async () => ({}), listAvailableExaminations: async () => [] } });
  await assert.rejects(() => service.profile({ principal: { type: "STAFF", staffId: "x" } }), { code: "STUDENT_AUTHENTICATION_REQUIRED" });
  await assert.rejects(() => service.examinations({ principal: null }), { code: "STUDENT_AUTHENTICATION_REQUIRED" });
});

test("student portal derives identity from verified principal", async () => {
  let received;
  const service = createStudentPortalService({ academicRepository: {
    getStudentAcademicProfile: async ({ studentId }) => ({ studentId }),
    listAvailableExaminations: async ({ studentId }) => { received = studentId; return []; }
  } });
  const profile = await service.profile({ principal: { type: "STUDENT", studentId: "student-123" } });
  assert.equal(profile.studentId, "student-123");
  await service.examinations({ principal: { type: "STUDENT", studentId: "student-123" } });
  assert.equal(received, "student-123");
});
