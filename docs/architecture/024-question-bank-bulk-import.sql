-- Auditable all-or-nothing bulk question authoring imports.
BEGIN;

CREATE TABLE IF NOT EXISTS question_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id),
  source_filename text NOT NULL CHECK (length(source_filename) BETWEEN 1 AND 120),
  source_sha256 bytea NOT NULL CHECK (octet_length(source_sha256) = 32),
  total_rows integer NOT NULL CHECK (total_rows BETWEEN 1 AND 500),
  imported_rows integer NOT NULL CHECK (imported_rows = total_rows),
  created_by uuid NOT NULL REFERENCES staff_accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE question_bank_questions
  ADD COLUMN IF NOT EXISTS import_batch_id uuid REFERENCES question_import_batches(id);

CREATE INDEX IF NOT EXISTS idx_question_import_batches_course
  ON question_import_batches(course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_question_bank_import_batch
  ON question_bank_questions(import_batch_id)
  WHERE import_batch_id IS NOT NULL;

INSERT INTO permissions (code, description)
VALUES ('question.import', 'Import up to 500 validated question drafts atomically into an assigned course question bank')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

COMMIT;
