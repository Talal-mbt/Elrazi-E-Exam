import test from "node:test";
import assert from "node:assert/strict";
import { validateIdentityDecision } from "./identity-workflow.mjs";

test("allows reviewer to open a pending case", () => {
  assert.deepEqual(validateIdentityDecision({
    currentStatus: "PENDING", nextStatus: "IN_REVIEW", reviewerId: "staff-1"
  }), { valid: true, code: "OK" });
});

test("requires a linked student before identity approval", () => {
  assert.equal(validateIdentityDecision({
    currentStatus: "IN_REVIEW", nextStatus: "APPROVED", reviewerId: "staff-1"
  }).code, "STUDENT_LINK_REQUIRED");
});

test("requires a reason for rejection and resubmission", () => {
  for (const nextStatus of ["REJECTED", "NEEDS_RESUBMISSION"]) {
    assert.equal(validateIdentityDecision({
      currentStatus: "IN_REVIEW", nextStatus, reviewerId: "staff-1", reason: "no"
    }).code, "DECISION_REASON_REQUIRED");
  }
});

test("blocks skipping review and changing a terminal decision", () => {
  assert.equal(validateIdentityDecision({
    currentStatus: "PENDING", nextStatus: "APPROVED", reviewerId: "staff-1", studentId: "s-1"
  }).code, "INVALID_STATUS_TRANSITION");
  assert.equal(validateIdentityDecision({
    currentStatus: "APPROVED", nextStatus: "REJECTED", reviewerId: "staff-1", reason: "change"
  }).code, "INVALID_STATUS_TRANSITION");
});

test("requires a reviewer for every transition", () => {
  assert.equal(validateIdentityDecision({
    currentStatus: "PENDING", nextStatus: "IN_REVIEW"
  }).code, "REVIEWER_REQUIRED");
});
