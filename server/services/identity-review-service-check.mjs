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
    async listReviewQueue() { return { items: [], limit: 25, offset: 0, hasMore: false }; },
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


test("identity review queue filters cases by active reviewer scope and exposes safe fields", async () => {
  const service = createIdentityReviewService({ identityRepository: {
    async getCaseScope() { return null; },
    async decideCase() { throw new Error("not used"); },
    async listReviewQueue() {
      return { limit: 25, offset: 0, hasMore: true, items: [
        { caseId: "case-1", studentNumber: "ELZ-001", status: "PENDING", submittedAt: "2026-12-01", collegeId: "college-1", departmentId: null },
        { caseId: "case-2", studentNumber: "ELZ-002", status: "PENDING", submittedAt: "2026-12-02", collegeId: "college-2", departmentId: null }
      ] };
    }
  }});
  const result = await service.listCases({ principal, limit: 25, offset: 0 });
  assert.deepEqual(result.items.map(item => item.caseId), ["case-1"]);
  assert.equal(result.hasMore, true);
  assert.equal("collegeId" in result.items[0], false);
});

test("identity review queue rejects unauthorized and invalid pagination requests", async () => {
  const service = createIdentityReviewService({ identityRepository: {
    async getCaseScope() { return null; }, async decideCase() {},
    async listReviewQueue() { return { items: [], limit: 25, offset: 0, hasMore: false }; }
  }});
  await assert.rejects(service.listCases({ principal: null }), { code: "AUTHENTICATION_REQUIRED" });
  await assert.rejects(service.listCases({ principal, limit: 0 }), { code: "INVALID_PAGINATION" });
});
