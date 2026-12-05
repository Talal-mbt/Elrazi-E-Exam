-- Student admission, flexible registration provenance and academic lifecycle history.
-- Existing identity profile fields remain encrypted; this migration stores no identity documents or plaintext names.
BEGIN;

ALTER TABLE students
  ADD COLUMN IF NOT EXISTS admitted_on date,
  ADD COLUMN IF NOT EXISTS registration_method text NOT NULL DEFAULT 'INDIVIDUAL',
  ADD COLUMN IF NOT EXISTS source_import_batch_id uuid REFERENCES data_import_batches(id);

ALTER TABLE students
  DROP CONSTRAINT IF EXISTS students_registration_method_check;
ALTER TABLE students
  ADD CONSTRAINT students_registration_method_check
  CHECK (registration_method IN ('INDIVIDUAL','BULK','MIGRATION','SYSTEM'));

CREATE INDEX IF NOT EXISTS idx_students_registration_method
  ON students(registration_method, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_students_import_batch
  ON students(source_import_batch_id)
  WHERE source_import_batch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS student_academic_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  event_type text NOT NULL CHECK (event_type IN (
    'ADMITTED','PROMOTED','REPEATED','FROZEN','REACTIVATED',
    'TRANSFERRED','WITHDRAWN','GRADUATED','STATUS_CORRECTED'
  )),
  effective_on date NOT NULL,
  previous_cohort_id uuid REFERENCES cohorts(id),
  new_cohort_id uuid REFERENCES cohorts(id),
  previous_year_level smallint CHECK (previous_year_level BETWEEN 1 AND 12),
  new_year_level smallint CHECK (new_year_level BETWEEN 1 AND 12),
  previous_status text,
  new_status text,
  reason_code text,
  reason text CHECK (reason IS NULL OR length(reason) <= 1000),
  source_reference text,
  recorded_by uuid NOT NULL REFERENCES staff_accounts(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_student_academic_events_timeline
  ON student_academic_events(student_id, effective_on DESC, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_academic_events_type
  ON student_academic_events(event_type, effective_on DESC);

COMMENT ON COLUMN students.registration_method IS
  'How the student record was initially created; does not imply identity verification.';
COMMENT ON COLUMN students.source_import_batch_id IS
  'Approved encrypted import batch that created this record, when applicable.';
COMMENT ON TABLE student_academic_events IS
  'Append-only academic lifecycle events: admission, promotion, repetition, freeze, transfer, withdrawal and graduation. Do not store plaintext identity data here.';

COMMIT;
