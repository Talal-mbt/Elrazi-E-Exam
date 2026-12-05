import test from "node:test";
import assert from "node:assert/strict";
import { createAttemptService } from "./attempt-service.mjs";

test("student start requires authenticated principal and server eligibility", async () => {
  let started = false;
  const service = createAttemptService({
    attemptRepository: { startAttempt: async () => { started = true; return { questions: [] }; } },
    eligibilityService: { check: async () => ({ eligible: false, reasons: ["IDENTITY_NOT_APPROVED"] }) }
  });
  await assert.rejects(() => service.start({ principal: null, examinationId: "exam" }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(() => service.start({ principal: { studentId: "s1" }, examinationId: "exam" }), { code: "STUDENT_NOT_ELIGIBLE" });
  assert.equal(started, false);
});

test("student cannot choose another student's identity for answer or submission", async () => {
  let args;
  const repo = {
    saveAnswer: async (input) => { args = input; return input; },
    submitAttempt: async (input) => input
  };
  const service = createAttemptService({ attemptRepository: repo, eligibilityService: { check: async () => ({ eligible: true, reasons: [] }) } });
  const answer = await service.answer({ principal: { studentId: "student-A" }, attemptId: "attempt", questionId: "q", selectedOptionKey: "B" });
  assert.equal(answer.studentId, "student-A");
  const submission = await service.submit({ principal: { studentId: "student-A" }, attemptId: "attempt" });
  assert.equal(submission.studentId, "student-A");
  await assert.rejects(() => service.submit({ principal: null, attemptId: "attempt" }), { code: "AUTHENTICATION_REQUIRED" });
});

test("grading requires exam.grade permission", async () => {
  const service = createAttemptService({
    attemptRepository: { gradeSubmittedAttempt: async () => ({ status: "GRADED" }) },
    eligibilityService: { check: async () => ({ eligible: true, reasons: [] }) }
  });
  await assert.rejects(
    () => service.grade({ principal: { staffId: "staff", assignments: [] }, attemptId: "a" }),
    { code: "FORBIDDEN" }
  );
});
