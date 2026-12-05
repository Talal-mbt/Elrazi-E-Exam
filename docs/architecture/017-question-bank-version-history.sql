-- Immutable revision history for the administrative question bank.
BEGIN;

CREATE TABLE IF NOT EXISTS question_bank_question_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES question_bank_questions(id) ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number > 0),
  change_type text NOT NULL CHECK (change_type IN ('CREATED','UPDATED','SUBMITTED','APPROVED','RETIRED')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  changed_by uuid REFERENCES staff_accounts(id),
  change_reason text CHECK (change_reason IS NULL OR length(change_reason) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, version_number)
);

INSERT INTO question_bank_question_versions
  (question_id, version_number, change_type, snapshot, changed_by, created_at)
SELECT q.id, 1, 'CREATED',
  jsonb_build_object(
    'courseId', q.course_id,
    'questionText', q.question_text,
    'options', q.options,
    'correctOptionKey', q.correct_option_key,
    'explanation', q.explanation,
    'sourceReference', q.source_reference,
    'status', q.status
  ),
  q.created_by,
  q.created_at
FROM question_bank_questions q
WHERE NOT EXISTS (
  SELECT 1 FROM question_bank_question_versions v WHERE v.question_id = q.id
);

INSERT INTO permissions (code, description)
VALUES ('question.retire', 'Retire a question from future examination use within assigned scope')
ON CONFLICT (code) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_question_versions_timeline
  ON question_bank_question_versions(question_id, version_number DESC);

COMMENT ON TABLE question_bank_question_versions IS
  'Immutable administrative history for question content and workflow changes; snapshots contain answer keys and must never be exposed to student clients.';

COMMIT;
