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

const scopedPublisher = {
  staffId: "00000000-0000-0000-0000-000000000010",
  assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["result.publish", "exam.grade"] }]
};

test("result publication requires its separate scoped permission", async () => {
  let published = false;
  const service = createResultService({ resultRepository: {
    ...repository(),
    async publishResults(input) { published = true; return { examinationId: input.examinationId }; }
  }});
  await assert.rejects(service.publish({
    principal: { ...scopedPublisher, assignments: [{ ...scopedPublisher.assignments[0], permissions: ["result.read"] }] },
    examinationId: "exam-1"
  }), { code: "FORBIDDEN" });
  const result = await service.publish({ principal: scopedPublisher, examinationId: "exam-1" });
  assert.equal(result.examinationId, "exam-1");
  assert.equal(published, true);
});

test("bulk grading is scoped, bounded and records the staff grader", async () => {
  const graded = [];
  const service = createResultService({
    resultRepository: repository(),
    attemptRepository: {
      async listPendingForExamination({ limit }) {
        if (limit === 1) return { attemptIds: [], remaining: 0 };
        assert.equal(limit, 250);
        return { attemptIds: ["attempt-1", "attempt-2"], remaining: 2 };
      },
      async gradeSubmittedAttempt(input) { graded.push(input); }
    }
  });
  const result = await service.gradePending({ principal: scopedPublisher, examinationId: "exam-1" });
  assert.equal(result.graded, 2);
  assert.equal(result.remaining, 0);
  assert.deepEqual(graded.map(item => item.gradedBy), [scopedPublisher.staffId, scopedPublisher.staffId]);
});

test("published student results are available only to the matching student principal", async () => {
  let studentId;
  const service = createResultService({ resultRepository: {
    ...repository(),
    async listPublishedResultsForStudent(input) { studentId = input.studentId; return [{ grade: "A" }]; }
  }});
  const result = await service.studentResults({ principal: { type: "STUDENT", studentId: "student-1" } });
  assert.equal(studentId, "student-1");
  assert.deepEqual(result, [{ grade: "A" }]);
  await assert.rejects(service.studentResults({ principal: { type: "STAFF", staffId: "staff-1", assignments: [] } }), { code: "STUDENT_AUTHENTICATION_REQUIRED" });
});
