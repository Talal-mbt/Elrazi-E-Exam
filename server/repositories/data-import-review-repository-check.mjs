import test from "node:test";
import assert from "node:assert/strict";
import { createDataImportReviewRepository } from "./data-import-review-repository.mjs";

function poolFor({ batch = { id: "00000000-0000-0000-0000-000000000001", status: "VALIDATED", total_rows: 2, valid_rows: 2, invalid_rows: 0, created_by: "creator-1" } } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT id, status")) return { rows: batch ? [batch] : [] };
      if (String(sql).includes("UPDATE data_import_batches")) return { rows: [{ id: batch.id, status: params[0] === batch.id && String(sql).includes("APPROVED") ? "APPROVED" : "REJECTED" }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { calls, pool: { connect: async () => client } };
}

test("approves only fully validated batches and writes an audit event transactionally", async () => {
  const fake = poolFor();
  const repo = createDataImportReviewRepository(fake.pool);
  await repo.approveBatch({ batchId: "00000000-0000-0000-0000-000000000001", reviewerId: "reviewer-2", note: null });
  assert.ok(fake.calls.some(c => c.sql.includes("FOR UPDATE")));
  assert.ok(fake.calls.some(c => c.sql.includes("status='APPROVED'")));
  assert.ok(fake.calls.some(c => c.sql.includes("'APPROVED'")));
  assert.ok(fake.calls.some(c => c.sql === "COMMIT"));
});

test("blocks creator self-approval and batches with invalid rows", async () => {
  const self = poolFor({ batch: { id: "00000000-0000-0000-0000-000000000001", status: "VALIDATED", total_rows: 1, valid_rows: 1, invalid_rows: 0, created_by: "creator-1" } });
  await assert.rejects(createDataImportReviewRepository(self.pool).approveBatch({ batchId: "00000000-0000-0000-0000-000000000001", reviewerId: "creator-1" }), { code: "IMPORT_SELF_APPROVAL_NOT_ALLOWED" });
  const invalid = poolFor({ batch: { id: "00000000-0000-0000-0000-000000000001", status: "STAGED", total_rows: 2, valid_rows: 1, invalid_rows: 1, created_by: "creator-1" } });
  await assert.rejects(createDataImportReviewRepository(invalid.pool).approveBatch({ batchId: "00000000-0000-0000-0000-000000000001", reviewerId: "reviewer-2" }), { code: "IMPORT_BATCH_NOT_APPROVABLE" });
});
