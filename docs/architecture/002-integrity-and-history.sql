-- Elrazi E-Exam: integrity, review history and academic progression
-- Depends on docs/architecture/001-core-schema.sql.
-- This migration is a design artifact and has not been applied to a production database.

BEGIN;

CREATE TABLE IF NOT EXISTS student_academic_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  cohort_id uuid REFERENCES cohorts(id),
  academic_year_level smallint CHECK (academic_year_level BETWEEN 1 AND 12),
  semester_id uuid REFERENCES semesters(id),
  academic_status text NOT NULL
    CHECK (academic_status IN ('ACTIVE','SUSPENDED','INCOMPLETE','PROMOTED','REPEATED','GRADUATED','WITHDRAWN')),
  valid_from date NOT NULL,
  valid_until date,
  source_reference text,
  recorded_by uuid REFERENCES staff_accounts(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);

CREATE INDEX IF NOT EXISTS idx_student_academic_history_timeline
  ON student_academic_history(student_id, valid_from DESC);

CREATE TABLE IF NOT EXISTS identity_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_case_id uuid NOT NULL REFERENCES identity_enrollment_cases(id),
  reviewer_staff_id uuid NOT NULL REFERENCES staff_accounts(id),
  action text NOT NULL
    CHECK (action IN ('OPENED','EVIDENCE_VIEWED','APPROVED','REJECTED','RESUBMISSION_REQUESTED','ACADEMIC_LINKED','DELETION_QUEUED','DELETION_VERIFIED')),
  reason text,
  linked_student_id uuid REFERENCES students(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_identity_review_events_case
  ON identity_review_events(enrollment_case_id, created_at);

CREATE TABLE IF NOT EXISTS exam_attempt_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  event_type text NOT NULL
    CHECK (event_type IN ('STARTED','ANSWER_SAVED','FLAG_CHANGED','CONNECTION_LOST','CONNECTION_RESTORED','SUBMITTED','AUTO_SUBMITTED','DEADLINE_REACHED','GRADED')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  client_event_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (attempt_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_exam_attempt_events_timeline
  ON exam_attempt_events(attempt_id, occurred_at);

CREATE TABLE IF NOT EXISTS result_adjustment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES exam_attempts(id),
  requested_by uuid NOT NULL REFERENCES staff_accounts(id),
  reviewed_by uuid REFERENCES staff_accounts(id),
  previous_score numeric(7,2) NOT NULL CHECK (previous_score BETWEEN 0 AND 100),
  proposed_score numeric(7,2) NOT NULL CHECK (proposed_score BETWEEN 0 AND 100),
  reason text NOT NULL CHECK (length(trim(reason)) >= 5),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by)
);

CREATE INDEX IF NOT EXISTS idx_result_adjustment_requests_pending
  ON result_adjustment_requests(status, requested_at);

CREATE TABLE IF NOT EXISTS api_idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_type text NOT NULL CHECK (principal_type IN ('STUDENT','STAFF','SERVICE')),
  principal_id uuid NOT NULL,
  route_key text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash bytea NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (principal_type, principal_id, route_key, idempotency_key),
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_api_idempotency_expiry
  ON api_idempotency_records(expires_at);

-- Core permissions are seeded as vocabulary only. Assignments must be scoped and
-- granted to named staff by an authorized university administrator.
INSERT INTO permissions (code, description) VALUES
  ('identity.case.read', 'View identity enrollment cases within assigned scope'),
  ('identity.case.review', 'Approve, reject, or request identity resubmission'),
  ('identity.evidence.view', 'View private identity evidence within assigned scope'),
  ('student.read', 'View student records within assigned scope'),
  ('student.academic.manage', 'Manage academic record links and progression'),
  ('question.read', 'Read approved question bank content'),
  ('question.write', 'Create and edit draft questions'),
  ('question.approve', 'Approve questions for examination use'),
  ('exam.create', 'Create and schedule examinations'),
  ('exam.monitor', 'Monitor active examination sessions'),
  ('result.read', 'Read examination results within assigned scope'),
  ('result.adjust.request', 'Request a result adjustment with justification'),
  ('result.adjust.approve', 'Approve another staff member result adjustment'),
  ('result.publish', 'Publish approved examination results'),
  ('report.export', 'Export authorized reports'),
  ('audit.read', 'Read audit records within assigned scope'),
  ('system.settings.manage', 'Manage protected system settings')
ON CONFLICT (code) DO NOTHING;

COMMIT;
