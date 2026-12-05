import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityReviewService } from "./identity-review-service.mjs";

const principal = {
  staffId: "staff-1",
  assignments: [{ isActive: true, collegeId: "college-1", departmentId: null, permissions: ["identity.case.review"] }]
};

test("identity review service derives reviewer from authenticated principal", async () => {
  let input;
  const service = createIdentityReviewService({
    identityRepository: { async decideCase(value) { input = value; return { status: value.nextStatus }; } }
  });
  await service.decide({
    principal, scope: { collegeId: "college-1" }, caseId: "case-1",
    expectedStatus: "IN_REVIEW", nextStatus: "REJECTED", reason: "Invalid document"
  });
  assert.equal(input.reviewerId, "staff-1");
  assert.equal(input.reviewerId === "client-supplied", false);
});

test("identity review service denies missing or out-of-scope staff", async () => {
  const service = createIdentityReviewService({
    identityRepository: { async decideCase() { throw new Error("must not reach repository"); } }
  });
  await assert.rejects(service.decide({
    principal: null, scope: {}, caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED"
  }), error => error.code === "AUTHENTICATION_REQUIRED");
  await assert.rejects(service.decide({
    principal, scope: { collegeId: "college-2" }, caseId: "case-1",
    expectedStatus: "IN_REVIEW", nextStatus: "APPROVED"
  }), error => error.code === "FORBIDDEN");
});
