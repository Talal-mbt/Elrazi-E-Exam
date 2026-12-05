import test from "node:test";
import assert from "node:assert/strict";
import { createResultService } from "./result-service.mjs";

function repository() {
  return {
    async getExamScope() { return { college_id: "c1", department_id: "d1" }; },
    async listResultsForAdmin(value) { return { examinationId: value.examinationId, results: [{ grade: "A" }] }; }
  };
}

test("authorized staff can read results only within repository-derived scope", async () => {
  const service = createResultService({ resultRepository: repository() });
  const result = await service.adminResults({
    principal: { staffId: "staff-7", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["result.read"] }] },
    examinationId: "exam-1"
  });
  assert.deepEqual(result, { examinationId: "exam-1", results: [{ grade: "A" }] });
});

test("client cannot supply a fake scope to read results", async () => {
  const service = createResultService({ resultRepository: repository() });
  await assert.rejects(service.adminResults({
    principal: { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "fake", departmentId: "fake", permissions: ["result.read"] }] },
    examinationId: "exam-1", scope: { collegeId: "fake", departmentId: "fake" }
  }), { code: "FORBIDDEN" });
});

test("student principals cannot read administrative results", async () => {
  const service = createResultService({ resultRepository: repository() });
  await assert.rejects(service.adminResults({ principal: { type: "STUDENT", studentId: "student-1" }, examinationId: "exam-1" }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(service.adminResults({ principal: null, examinationId: "exam-1" }), { code: "AUTHENTICATION_REQUIRED" });
});
