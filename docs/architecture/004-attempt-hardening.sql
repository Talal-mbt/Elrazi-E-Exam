-- Attempt lifecycle hardening. Depends on migrations 001 and 002.
BEGIN;

-- At most one active publication per examination.
CREATE UNIQUE INDEX IF NOT EXISTS uq_result_publications_one_active
  ON result_publications(examination_id) WHERE is_active = true;

-- Server snapshots must be arrays; answer keys remain server-side in JSONB.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ck_exam_attempt_snapshot_array'
  ) THEN
    ALTER TABLE exam_attempts
      ADD CONSTRAINT ck_exam_attempt_snapshot_array
      CHECK (jsonb_typeof(question_snapshot) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_attempt_deadline_active
  ON exam_attempts(deadline_at) WHERE status = 'IN_PROGRESS';
CREATE INDEX IF NOT EXISTS idx_attempt_exam_status
  ON exam_attempts(examination_id, status);
CREATE INDEX IF NOT EXISTS idx_exam_answers_saved
  ON exam_answers(attempt_id, saved_at DESC);
CREATE INDEX IF NOT EXISTS idx_question_set_order
  ON examination_question_sets(examination_id, position);

COMMIT;
