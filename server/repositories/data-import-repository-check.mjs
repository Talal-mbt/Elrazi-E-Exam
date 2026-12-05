import test from "node:test";
import assert from "node:assert/strict";
import { createDataImportRepository } from "./data-import-repository.mjs";

function poolFor({ duplicate = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes("INSERT INTO data_import_batches")) {
        if (duplicate) throw Object.assign(new Error("duplicate"), { code: "23505" });
        return { rows: [{ id: "batch-1", entity_type: params[0], status: params[4], total_rows: params[5], valid_rows: params[6], invalid_rows: params[7], created_at: "now" }] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE", params: [] }); }
  };
  return { calls, pool: { connect: async () => client } };
}

const batchInput = {
  entityType: "STUDENT", sourceFilename: "students.csv",
  sourceSha256: Buffer.alloc(32, 1), mappingVersion: "v1", createdBy: "staff-1",
  mappingConfig: { student_number: "Student ID" },
  validation: { totalRows: 1, validRows: 1, invalidRows: 0 },
  records: [{
    rowNumber: 1, payloadCiphertext: Buffer.from("encrypted"),
    encryptionNonce: Buffer.alloc(12), encryptionKeyVersion: "kms-v1",
    payloadFingerprint: Buffer.alloc(32, 2), status: "VALID", fieldErrors: []
  }]
};

test("persists batch and encrypted row records in one transaction", async () => {
  const fake = poolFor();
  const repository = createDataImportRepository(fake.pool);
  const result = await repository.createBatch(batchInput);
  assert.equal(result.id, "batch-1");
  assert.ok(fake.calls.some(call => call.sql === "BEGIN"));
  assert.ok(fake.calls.some(call => call.sql.includes("INSERT INTO data_import_records")));
  assert.ok(fake.calls.some(call => call.sql === "COMMIT"));
  const recordInsert = fake.calls.find(call => call.sql.includes("INSERT INTO data_import_records"));
  assert.equal(recordInsert.params[2].toString(), "encrypted");
  assert.equal(JSON.stringify(recordInsert.params).includes("student_number"), false);
});

test("rolls back and reports duplicate source batches safely", async () => {
  const fake = poolFor({ duplicate: true });
  const repository = createDataImportRepository(fake.pool);
  await assert.rejects(() => repository.createBatch(batchInput), { code: "IMPORT_SOURCE_ALREADY_STAGED" });
  assert.ok(fake.calls.some(call => call.sql === "ROLLBACK"));
});
