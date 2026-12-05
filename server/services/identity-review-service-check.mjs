import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityReviewService } from "./identity-review-service.mjs";

const principal = {
  staffId: "staff-1",
  assignments: [{ isActive: true, collegeId: "college-1", departmentId: null, permissions: ["identity.case.review"] }]
};
function makeRepository(scope) {
  return {
    async getCaseScope() { return scope; },
    async decideCase(value) { return { status: value.nextStatus, reviewerId: value.reviewerId }; }
  };
}

test("identity review service derives scope and reviewer from trusted server context", async () => {
  const service = createIdentityReviewService({ identityRepository: makeRepository({ college_id: "college-1", department_id: null }) });
  const result = await service.decide({
    principal, scope: { collegeId: "attacker-controlled" }, caseId: "case-1",
    expectedStatus: "IN_REVIEW", nextStatus: "REJECTED", reason: "Invalid document"
  });
  assert.equal(result.reviewerId, "staff-1");
  assert.equal(result.status, "REJECTED");
});

test("identity review service denies missing or out-of-scope staff", async () => {
  const service = createIdentityReviewService({ identityRepository: makeRepository({ college_id: "college-2", department_id: null }) });
  await assert.rejects(service.decide({
    principal: null, caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED"
  }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(service.decide({
    principal, caseId: "case-1", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED"
  }), { code: "FORBIDDEN" });
});

test("unlinked identity cases require a university-wide review assignment", async () => {
  const service = createIdentityReviewService({ identityRepository: makeRepository({ college_id: null, department_id: null }) });
  await assert.rejects(service.decide({
    principal, caseId: "unlinked", expectedStatus: "IN_REVIEW", nextStatus: "APPROVED"
  }), { code: "FORBIDDEN" });
});
