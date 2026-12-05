import test from "node:test";
import assert from "node:assert/strict";
import { createDataImportService } from "./data-import-service.mjs";

const staff = {
  staffId: "staff-1",
  assignments: [{ isActive: true, collegeId: null, departmentId: null, permissions: ["data.import.manage"] }]
};
const row = {
  student_number: "00001234",
  full_name_ar: "اسم تجريبي",
  full_name_en: "Demo Student",
  cohort_code: "MED-2026",
  current_academic_year: 1,
  academic_status: "ACTIVE"
};

test("encrypts every row before repository persistence and returns aggregate validation only", async () => {
  let captured;
  const service = createDataImportService({
    importRepository: { async createBatch(input) { captured = input; return { id: "batch-1", status: "VALIDATED" }; } },
    encryptionProvider: {
      async encrypt(plaintext) {
        assert.equal(plaintext.includes("00001234"), true);
        return { ciphertext: Buffer.from("cipher:" + plaintext), nonce: Buffer.alloc(12), keyVersion: "kms-v1" };
      },
      async fingerprint() { return Buffer.alloc(32, 3); }
    }
  });
  const result = await service.createBatch({
    principal: staff,
    entityType: "STUDENT",
    sourceFilename: "students.csv",
    sourceSha256: "a".repeat(64),
    mappingVersion: "elrazi-v1",
    rows: [row]
  });
  assert.deepEqual(result, { id: "batch-1", status: "VALIDATED" });
  assert.equal(captured.records.length, 1);
  assert.equal(captured.records[0].status, "VALID");
  assert.equal(Buffer.isBuffer(captured.records[0].payloadCiphertext), true);
  assert.equal(JSON.stringify(captured).includes("00001234"), false);
  assert.equal(captured.validation.validRows, 1);
});

test("retains invalid rows only as encrypted payload plus safe field error codes", async () => {
  let captured;
  const service = createDataImportService({
    importRepository: { async createBatch(input) { captured = input; return { id: "batch-2", status: "STAGED" }; } },
    encryptionProvider: {
      async encrypt() { return { ciphertext: Buffer.alloc(32, 9), nonce: Buffer.alloc(12), keyVersion: "v1" }; },
      async fingerprint() { return Buffer.alloc(32, 4); }
    }
  });
  await service.createBatch({
    principal: staff, entityType: "STUDENT", sourceFilename: "students.csv",
    sourceSha256: "b".repeat(64), mappingVersion: "v1",
    rows: [{ ...row, student_number: "PRIVATE-ID", full_name_ar: "" }]
  });
  assert.equal(captured.records[0].status, "INVALID");
  assert.ok(captured.records[0].fieldErrors.some(error => error.field === "full_name_ar"));
  assert.equal(JSON.stringify(captured.records[0].fieldErrors).includes("PRIVATE-ID"), false);
});

test("denies staff without import permission", async () => {
  const service = createDataImportService({
    importRepository: { async createBatch() { throw new Error("must not persist"); } },
    encryptionProvider: {
      async encrypt() { throw new Error("must not encrypt"); },
      async fingerprint() { throw new Error("must not fingerprint"); }
    }
  });
  await assert.rejects(() => service.createBatch({
    principal: { ...staff, assignments: [] }, entityType: "STUDENT",
    sourceFilename: "students.csv", sourceSha256: "c".repeat(64),
    mappingVersion: "v1", rows: [row]
  }), { code: "FORBIDDEN" });
});

test("fails closed without an encryption provider", () => {
  assert.throws(() => createDataImportService({
    importRepository: { createBatch() {} }, encryptionProvider: null
  }));
});

test("rejects malformed source checksums and traversal filenames", async () => {
  const service = createDataImportService({
    importRepository: { async createBatch() { throw new Error("must not persist"); } },
    encryptionProvider: {
      async encrypt() { throw new Error("must not encrypt"); },
      async fingerprint() { throw new Error("must not fingerprint"); }
    }
  });
  await assert.rejects(() => service.createBatch({
    principal: staff, entityType: "STUDENT", sourceFilename: "../students.csv",
    sourceSha256: "bad", mappingVersion: "v1", rows: [row]
  }), { code: "INVALID_IMPORT_FILENAME" });
});

test("rejects nested mapping metadata that could accidentally contain row values", async () => {
  const service = createDataImportService({
    importRepository: { async createBatch() { throw new Error("must not persist"); } },
    encryptionProvider: {
      async encrypt() { throw new Error("must not encrypt"); },
      async fingerprint() { throw new Error("must not fingerprint"); }
    }
  });
  await assert.rejects(() => service.createBatch({
    principal: staff, entityType: "STUDENT", sourceFilename: "students.csv",
    sourceSha256: "d".repeat(64), mappingVersion: "v1",
    mappingConfig: { student_number: { header: "Student ID", value: "private" } },
    rows: [row]
  }), { code: "INVALID_MAPPING_CONFIG" });
});
