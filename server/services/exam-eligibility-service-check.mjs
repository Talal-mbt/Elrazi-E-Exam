import test from "node:test";
import assert from "node:assert/strict";
import { createExamEligibilityService } from "./exam-eligibility-service.mjs";

const validRecord = {
  identityStatus: "APPROVED",
  academicStatus: "ACTIVE",
  courseRegistrationStatus: "REGISTERED",
  examAssignmentStatus: "ASSIGNED",
  examStatus: "OPEN",
  opensAt: "2026-12-05T08:00:00.000Z",
  closesAt: "2026-12-05T12:00:00.000Z",
  maxAttempts: 2,
  attemptsUsed: 0
};
const now = new Date("2026-12-05T10:00:00.000Z");

test("service evaluates repository facts, not client-supplied eligibility flags", async () => {
  let received;
  const service = createExamEligibilityService({
    studentRepository: {
      async getExamEligibilityRecord(input) {
        received = input;
        return validRecord;
      }
    },
    clock: () => now
  });
  const result = await service.check({ studentId: "student-1", examinationId: "exam-1" });
  assert.deepEqual(received, { studentId: "student-1", examinationId: "exam-1" });
  assert.deepEqual(result, { eligible: true, reasons: [] });
});

test("service fails closed when student or exam is absent", async () => {
  const service = createExamEligibilityService({
    studentRepository: { async getExamEligibilityRecord() { return null; } },
    clock: () => now
  });
  assert.deepEqual(await service.check({ studentId: "missing", examinationId: "missing" }), {
    eligible: false, reasons: ["STUDENT_OR_EXAM_NOT_FOUND"]
  });
});

test("service blocks attempts based on trusted repository state", async () => {
  const service = createExamEligibilityService({
    studentRepository: {
      async getExamEligibilityRecord() { return { ...validRecord, attemptsUsed: 2 }; }
    },
    clock: () => now
  });
  const result = await service.check({ studentId: "student-1", examinationId: "exam-1" });
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes("ATTEMPTS_EXHAUSTED"));
});
