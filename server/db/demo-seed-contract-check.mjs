import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("./demo-seed.sql", import.meta.url), "utf8");

test("demo seed is explicitly a 12000-student synthetic dataset", () => {
  assert.match(sql, /Exactly 12,000 fictional students/);
  assert.match(sql, /actual_count <> 12000/);
  assert.match(sql, /'ELRAZI-12000-STUDENTS'/);
  assert.match(sql, /'DEMO-SEED-v1'/);\n  assert.match(sql, /programme_curricula/);\n  assert.match(sql, /programme_specializations/);\n  assert.match(sql, /'DEMO-GRAD'/);
});

test("demo student and academic records are provenance-marked", () => {
  assert.match(sql, /academic_status, is_demo/);
  assert.match(sql, /source_reference, is_demo/);
  assert.match(sql, /course_registrations \(id, student_id, course_offering_id, status, is_demo\)/);
});

test("programme durations with missing current confirmation are flagged provisional", () => {
  assert.match(sql, /'DEMO-RAD'[\s\S]*?true,'Provisional demo duration/);
  assert.match(sql, /'DEMO-DT'[\s\S]*?true,'Provisional demo duration/);
});
