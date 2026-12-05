import test from "node:test";
import assert from "node:assert/strict";
import { evaluateExamEligibility } from "./exam-eligibility.mjs";

const valid = {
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

test("allows a student meeting every server-verified requirement", () => {
  assert.deepEqual(evaluateExamEligibility(valid, now), { eligible: true, reasons: [] });
});

test("blocks students whose identity is not approved", () => {
  const result = evaluateExamEligibility({ ...valid, identityStatus: "PENDING" }, now);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes("IDENTITY_NOT_APPROVED"));
});

test("blocks inactive academic records and missing course registration", () => {
  const result = evaluateExamEligibility({
    ...valid, academicStatus: "SUSPENDED", courseRegistrationStatus: "DROPPED"
  }, now);
  assert.ok(result.reasons.includes("ACADEMIC_STATUS_NOT_ACTIVE"));
  assert.ok(result.reasons.includes("COURSE_NOT_REGISTERED"));
});

test("enforces the exam opening and closing window", () => {
  assert.ok(evaluateExamEligibility(valid, new Date("2026-12-05T07:59:59Z")).reasons.includes("EXAM_NOT_STARTED"));
  assert.ok(evaluateExamEligibility(valid, new Date("2026-12-05T12:00:00Z")).reasons.includes("EXAM_CLOSED"));
});

test("blocks exhausted attempts and malformed attempt limits", () => {
  assert.ok(evaluateExamEligibility({ ...valid, attemptsUsed: 2 }, now).reasons.includes("ATTEMPTS_EXHAUSTED"));
  assert.ok(evaluateExamEligibility({ ...valid, maxAttempts: 0 }, now).reasons.includes("INVALID_ATTEMPT_CONFIGURATION"));
});

test("blocks an unassigned exam even when all other conditions pass", () => {
  assert.ok(evaluateExamEligibility({ ...valid, examAssignmentStatus: "NOT_ASSIGNED" }, now).reasons.includes("EXAM_NOT_ASSIGNED"));
});
