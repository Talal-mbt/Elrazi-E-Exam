import test from "node:test";
import assert from "node:assert/strict";
import { createDataImportReviewService } from "./data-import-review-service.mjs";

const reviewer = { staffId: "reviewer-2", assignments: [{ isActive: true, collegeId: null, departmentId: null, permissions: ["data.import.approve"] }] };

test("requires the separate import approval permission", async () => {
  const service = createDataImportReviewService({ importRepository: { async approveBatch() { throw new Error("must not run"); }, async rejectBatch() {} } });
  await assert.rejects(service.approve({ principal: { staffId: "staff-1", assignments: [] }, batchId: "00000000-0000-0000-0000-000000000001" }), { code: "FORBIDDEN" });
});

test("delegates approval to a separately authorized reviewer", async () => {
  let input;
  const service = createDataImportReviewService({ importRepository: { async approveBatch(value) { input = value; return { status: "APPROVED" }; }, async rejectBatch() {} } });
  const result = await service.approve({ principal: reviewer, batchId: "00000000-0000-0000-0000-000000000001", note: "Registry totals verified" });
  assert.equal(result.status, "APPROVED");
  assert.equal(input.reviewerId, "reviewer-2");
  assert.equal(input.note, "Registry totals verified");
});

test("requires a meaningful rejection reason", async () => {
  const service = createDataImportReviewService({ importRepository: { async approveBatch() {}, async rejectBatch() { throw new Error("must not run"); } } });
  await assert.rejects(service.reject({ principal: reviewer, batchId: "00000000-0000-0000-0000-000000000001", reason: " " }), { code: "IMPORT_REJECTION_REASON_REQUIRED" });
});
