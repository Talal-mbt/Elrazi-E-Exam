import test from "node:test";
import assert from "node:assert/strict";
import { createResultService } from "./result-service.mjs";

function repository() {
  return {
    async getExamScope() { return { college_id: "c1", department_id: "d1" }; },
    async publishExamResults(value) { return { ...value, is_active: true }; },
    async listPublishedResultsForStudent(value) { return [value]; }
  };
}

test("authorized staff can publish only within repository-derived scope", async () => {
  const service = createResultService({ resultRepository: repository() });
  const result = await service.publish({
    principal: { staffId: "staff-7", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["result.publish"] }] },
    examinationId: "exam-1"
  });
  assert.deepEqual(result, { examinationId: "exam-1", publishedBy: "staff-7", is_active: true });
});

test("client cannot supply a fake scope to gain publication permission", async () => {
  const service = createResultService({ resultRepository: repository() });
  await assert.rejects(service.publish({
    principal: { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "fake", departmentId: "fake", permissions: ["result.publish"] }] },
    examinationId: "exam-1", scope: { collegeId: "fake", departmentId: "fake" }
  }), { code: "FORBIDDEN" });
});

test("blocks unauthenticated staff and limits student results to verified student principal", async () => {
  const service = createResultService({ resultRepository: repository() });
  await assert.rejects(service.publish({ principal: null, examinationId: "exam-1" }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(service.studentResults({ principal: { studentId: "student-1" } }), { code: "AUTHENTICATION_REQUIRED" });
  const rows = await service.studentResults({ principal: { type: "STUDENT", studentId: "student-1" } });
  assert.deepEqual(rows, [{ studentId: "student-1" }]);
});
