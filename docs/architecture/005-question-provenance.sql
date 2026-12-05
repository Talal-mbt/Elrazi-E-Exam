-- Question bank provenance and duplicate detection.
BEGIN;
ALTER TABLE question_bank_questions
  ADD COLUMN IF NOT EXISTS source_reference text,
  ADD COLUMN IF NOT EXISTS content_hash bytea;
CREATE INDEX IF NOT EXISTS idx_question_content_hash
  ON question_bank_questions(content_hash) WHERE content_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_question_course_status
  ON question_bank_questions(course_id, status, created_at DESC);
COMMIT;
