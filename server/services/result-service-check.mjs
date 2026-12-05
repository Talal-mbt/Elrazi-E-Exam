import test from "node:test";
import assert from "node:assert/strict";
import { createResultService } from "./result-service.mjs";

test("only authorized staff can publish and publisher comes from principal", async () => {
  let input;
  const service = createResultService({
    resultRepository: {
      async publishExamResults(value) { input = value; return { is_active: true }; },
      async listPublishedResultsForStudent() { return []; }
    }
  });
  await service.publish({
    principal: { staffId: "staff-7", assignments: [{ isActive: true, collegeId: "c1", permissions: ["result.publish"] }] },
    examinationId: "exam-1", scope: { collegeId: "c1" }
  });
  assert.deepEqual(input, { examinationId: "exam-1", publishedBy: "staff-7" });
});

test("blocks publication without permission or authenticated staff", async () => {
  const service = createResultService({
    resultRepository: { async publishExamResults() {}, async listPublishedResultsForStudent() { return []; } }
  });
  await assert.rejects(service.publish({
    principal: { staffId: "staff-1", assignments: [] }, examinationId: "exam-1", scope: {}
  }), error => error.code === "FORBIDDEN");
  await assert.rejects(service.publish({
    principal: null, examinationId: "exam-1", scope: {}
  }), error => error.code === "AUTHENTICATION_REQUIRED");
});

test("students can read only their own publication-gated results", async () => {
  let requested;
  const service = createResultService({
    resultRepository: {
      async publishExamResults() {},
      async listPublishedResultsForStudent(value) { requested = value; return []; }
    }
  });
  await assert.rejects(service.studentResults({
    principal: { studentId: "student-1" }, studentId: "student-2"
  }), error => error.code === "FORBIDDEN");
  await service.studentResults({
    principal: { studentId: "student-1" }, studentId: "student-1"
  });
  assert.deepEqual(requested, { studentId: "student-1" });
});
