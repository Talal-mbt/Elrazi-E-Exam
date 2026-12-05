import test from "node:test";
import assert from "node:assert/strict";
import { validateImportRows } from "./import-validation.mjs";

test("validates student rows without coercing student numbers or years", () => {
  const result = validateImportRows({
    entityType: "STUDENT",
    rows: [
      { student_number: "00001234", full_name_ar: "طالب تجريبي", full_name_en: "Demo Student", cohort_code: "MED-2024", current_academic_year: 2, academic_status: "ACTIVE" },
      { student_number: 1234, cohort_code: "MED-2024", current_academic_year: "2" }
    ]
  });
  assert.deepEqual(result.validRowNumbers, [1]);
  assert.equal(result.invalidRows, 1);
  assert.ok(result.invalidRowDetails[0].fieldErrors.some(x => x.field === "student_number"));
  assert.ok(result.invalidRowDetails[0].fieldErrors.some(x => x.field === "current_academic_year"));
});

test("rejects duplicate student numbers inside the same import batch", () => {
  const result = validateImportRows({
    entityType: "STUDENT",
    rows: [
      { student_number: "S-1", full_name_ar: "طالب", full_name_en: "Student", cohort_code: "C-1", current_academic_year: 1 },
      { student_number: "S-1", cohort_code: "C-1", current_academic_year: 1 }
    ]
  });
  assert.equal(result.validRows, 1);
  assert.ok(result.invalidRowDetails[0].fieldErrors.some(x => x.code === "DUPLICATE_WITHIN_BATCH"));
});

test("validates question option count, unique keys and correct answer reference", () => {
  const result = validateImportRows({
    entityType: "QUESTION_BANK",
    rows: [{
      course_code: "MED101", stem: "Question", source_reference: "Reference 1",
      correct_option_key: "E",
      options: ["A", "B", "C", "D"].map(key => ({ key, text: key }))
    }]
  });
  assert.equal(result.invalidRows, 1);
  assert.ok(result.invalidRowDetails[0].fieldErrors.some(x => x.field === "options"));
});

test("validation output never echoes source values or personal identifiers", () => {
  const secret = "SENSITIVE-STUDENT-NAME-0001";
  const result = validateImportRows({
    entityType: "STUDENT",
    rows: [{ student_number: secret, cohort_code: "", current_academic_year: 0 }]
  });
  assert.equal(JSON.stringify(result).includes(secret), false);
  assert.equal(JSON.stringify(result).includes("cohort_code"), true);
});

test("rejects unknown import entity types without exposing row payloads", () => {
  const result = validateImportRows({ entityType: "UNKNOWN", rows: [{ secret: "value" }] });
  assert.equal(result.invalidRows, 1);
  assert.equal(JSON.stringify(result).includes("value"), false);
});
