import assert from "node:assert/strict";
import { createDatabasePool } from "./pool.mjs";

const pool = createDatabasePool();
try {
  const counts = await pool.query(`
    SELECT
      (SELECT count(*) FROM colleges WHERE is_demo) AS colleges,
      (SELECT count(*) FROM departments WHERE is_demo) AS departments,
      (SELECT count(*) FROM programmes WHERE is_demo) AS programmes,
      (SELECT count(*) FROM programme_curricula WHERE is_demo) AS curricula,
      (SELECT count(*) FROM programme_specializations WHERE is_demo) AS specializations,
      (SELECT count(*) FROM cohorts WHERE is_demo) AS cohorts,
      (SELECT count(*) FROM students WHERE is_demo) AS students,
      (SELECT count(*) FROM courses WHERE is_demo) AS courses,
      (SELECT count(*) FROM course_offerings WHERE is_demo) AS course_offerings,
      (SELECT count(*) FROM course_registrations WHERE is_demo) AS registrations,
      (SELECT count(*) FROM student_academic_history WHERE is_demo) AS history,
      (SELECT count(*) FROM programmes WHERE is_demo AND duration_is_provisional) AS provisional_programmes
  `);
  const row = counts.rows[0];
  const expected = {
    colleges: 9, departments: 9, programmes: 8, curricula: 8,
    specializations: 8, cohorts: 35, students: 12000, courses: 140,
    course_offerings: 760, registrations: 48000, history: 32250,
    provisional_programmes: 2
  };
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(Number(row[key]), value, `Unexpected demo ${key} count`);
  }

  const invalidLinks = await pool.query(`
    SELECT count(*) AS total
    FROM courses c
    JOIN programmes p ON p.id=c.programme_id
    WHERE c.is_demo AND (
      c.curriculum_id IS NULL OR c.specialization_id IS NULL OR
      NOT EXISTS (SELECT 1 FROM programme_curricula pc WHERE pc.id=c.curriculum_id AND pc.programme_id=c.programme_id) OR
      NOT EXISTS (SELECT 1 FROM programme_specializations ps WHERE ps.id=c.specialization_id AND ps.programme_id=c.programme_id)
    )
  `);
  assert.equal(Number(invalidLinks.rows[0].total), 0, "Every demo course must link to its programme curriculum and specialization");

  const sample = await pool.query(
    "SELECT student_number FROM students WHERE student_number=$1 AND is_demo=true",
    ["DEMO-MED-2022-0001"]
  );
  assert.equal(sample.rowCount, 1, "Expected stable sample student number");

  const registry = await pool.query(
    "SELECT expected_students, actual_students FROM demo_dataset_registry WHERE seed_key=$1",
    ["ELRAZI-12000-STUDENTS"]
  );
  assert.equal(registry.rowCount, 1);
  assert.equal(Number(registry.rows[0].expected_students), 12000);
  assert.equal(Number(registry.rows[0].actual_students), 12000);

  process.stdout.write("Demo database integration verified: " + JSON.stringify(expected) + "\n");
} finally {
  await pool.end();
}
