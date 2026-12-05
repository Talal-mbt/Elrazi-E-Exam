-- Explicit demo provenance and provisional academic duration metadata.
-- This migration does not mark any existing university record as demo.
BEGIN;

ALTER TABLE colleges ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE departments ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE programmes ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE programmes ADD COLUMN IF NOT EXISTS duration_is_provisional boolean NOT NULL DEFAULT false;
ALTER TABLE programmes ADD COLUMN IF NOT EXISTS duration_source text;
ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE students ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE course_offerings ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE course_registrations ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE student_academic_history ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_students_demo_number
  ON students(student_number) WHERE is_demo = true;
CREATE INDEX IF NOT EXISTS idx_students_demo_cohort
  ON students(cohort_id, current_academic_year) WHERE is_demo = true;
CREATE INDEX IF NOT EXISTS idx_course_registrations_demo_student
  ON course_registrations(student_id, status) WHERE is_demo = true;

CREATE TABLE IF NOT EXISTS demo_dataset_registry (
  seed_key text PRIMARY KEY,
  version text NOT NULL,
  expected_students integer NOT NULL CHECK (expected_students >= 0),
  actual_students integer NOT NULL CHECK (actual_students >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN programmes.duration_is_provisional IS
  'True when programme duration is a configurable demo assumption awaiting registrar confirmation.';
COMMENT ON TABLE demo_dataset_registry IS
  'Tracks synthetic datasets in isolated demo environments; never use as a source of official student truth.';

COMMIT;
