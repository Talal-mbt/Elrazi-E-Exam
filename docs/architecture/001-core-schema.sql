-- Elrazi E-Exam: initial PostgreSQL domain schema
-- This migration defines the core data model only. It does NOT configure authentication,
-- row-level security policies, encryption keys, object storage, or production deployment.
-- Apply only after reviewing the deployment-specific security model.

BEGIN;

CREATE TABLE IF NOT EXISTS colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES colleges(id),
  code text,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, code)
);

CREATE TABLE IF NOT EXISTS programmes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES departments(id),
  code text UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  duration_years smallint CHECK (duration_years BETWEEN 1 AND 12),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cohorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id uuid NOT NULL REFERENCES programmes(id),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  admission_year smallint,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE,
  starts_on date,
  ends_on date,
  is_current boolean NOT NULL DEFAULT false,
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS semesters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id uuid NOT NULL REFERENCES academic_years(id),
  code text NOT NULL,
  name text NOT NULL,
  starts_on date,
  ends_on date,
  is_current boolean NOT NULL DEFAULT false,
  UNIQUE (academic_year_id, code),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_number text NOT NULL UNIQUE,
  cohort_id uuid REFERENCES cohorts(id),
  current_academic_year smallint CHECK (current_academic_year BETWEEN 1 AND 12),
  academic_status text NOT NULL DEFAULT 'PENDING'
    CHECK (academic_status IN ('PENDING','ACTIVE','SUSPENDED','GRADUATED','WITHDRAWN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_identity_profiles (
  student_id uuid PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  full_name_ar_ciphertext bytea,
  full_name_en_ciphertext bytea,
  national_id_ciphertext bytea,
  national_id_lookup_hmac bytea UNIQUE,
  date_of_birth date,
  nationality_ciphertext bytea,
  identity_verified_at timestamptz,
  identity_verified_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity_enrollment_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid REFERENCES students(id),
  submitted_student_number text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','IN_REVIEW','NEEDS_RESUBMISSION','APPROVED','REJECTED')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  decision_reason text,
  ocr_extracted_fields jsonb,
  ocr_reviewed_fields jsonb,
  evidence_deletion_status text NOT NULL DEFAULT 'NOT_READY'
    CHECK (evidence_deletion_status IN ('NOT_READY','QUEUED','IN_PROGRESS','VERIFIED','FAILED')),
  evidence_deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS identity_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_case_id uuid NOT NULL REFERENCES identity_enrollment_cases(id) ON DELETE CASCADE,
  evidence_type text NOT NULL
    CHECK (evidence_type IN ('PASSPORT','NATIONAL_ID','BIRTH_CERTIFICATE','LIVE_SELFIE','OTHER')),
  private_object_key text NOT NULL,
  mime_type text NOT NULL,
  captured_at timestamptz,
  quality_metadata jsonb,
  delete_after timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id uuid NOT NULL REFERENCES programmes(id),
  code text NOT NULL,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  academic_year_level smallint CHECK (academic_year_level BETWEEN 1 AND 12),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (programme_id, code)
);

CREATE TABLE IF NOT EXISTS course_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id),
  semester_id uuid NOT NULL REFERENCES semesters(id),
  cohort_id uuid NOT NULL REFERENCES cohorts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, semester_id, cohort_id)
);

CREATE TABLE IF NOT EXISTS course_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  course_offering_id uuid NOT NULL REFERENCES course_offerings(id),
  status text NOT NULL DEFAULT 'REGISTERED'
    CHECK (status IN ('REGISTERED','DROPPED','COMPLETED','INCOMPLETE')),
  registered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, course_offering_id)
);

CREATE TABLE IF NOT EXISTS staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_subject text NOT NULL UNIQUE,
  display_name text NOT NULL,
  email text,
  is_active boolean NOT NULL DEFAULT true,
  mfa_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text
);

CREATE TABLE IF NOT EXISTS permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  description text NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS staff_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  college_id uuid REFERENCES colleges(id),
  department_id uuid REFERENCES departments(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_role_assignments_scope
  ON staff_role_assignments(staff_id, role_id, college_id, department_id);

CREATE TABLE IF NOT EXISTS question_bank_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id),
  question_text text NOT NULL,
  options jsonb NOT NULL,
  correct_option_key text NOT NULL,
  explanation text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','IN_REVIEW','APPROVED','RETIRED')),
  created_by uuid REFERENCES staff_accounts(id),
  approved_by uuid REFERENCES staff_accounts(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(options) = 'array')
);

CREATE TABLE IF NOT EXISTS examinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_offering_id uuid NOT NULL REFERENCES course_offerings(id),
  title text NOT NULL,
  question_count integer NOT NULL DEFAULT 200 CHECK (question_count > 0),
  duration_seconds integer NOT NULL DEFAULT 7200 CHECK (duration_seconds > 0),
  opens_at timestamptz,
  closes_at timestamptz,
  max_attempts integer NOT NULL DEFAULT 1 CHECK (max_attempts > 0),
  selection_mode text NOT NULL DEFAULT 'RANDOM'
    CHECK (selection_mode IN ('RANDOM','FIXED')),
  question_order_randomized boolean NOT NULL DEFAULT true,
  option_order_randomized boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','SCHEDULED','OPEN','CLOSED','ARCHIVED')),
  created_by uuid REFERENCES staff_accounts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (closes_at IS NULL OR opens_at IS NULL OR closes_at > opens_at)
);

CREATE TABLE IF NOT EXISTS examination_question_sets (
  examination_id uuid NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES question_bank_questions(id),
  position integer,
  marks numeric(6,2) NOT NULL DEFAULT 0.5 CHECK (marks >= 0),
  PRIMARY KEY (examination_id, question_id)
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  examination_id uuid NOT NULL REFERENCES examinations(id),
  student_id uuid NOT NULL REFERENCES students(id),
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  status text NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (status IN ('IN_PROGRESS','SUBMITTED','AUTO_SUBMITTED','GRADED','VOIDED')),
  started_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz NOT NULL,
  submitted_at timestamptz,
  question_snapshot jsonb NOT NULL,
  score numeric(7,2),
  grade text CHECK (grade IN ('A','B','C','D','F')),
  graded_at timestamptz,
  UNIQUE (examination_id, student_id, attempt_number)
);

CREATE TABLE IF NOT EXISTS exam_answers (
  attempt_id uuid NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES question_bank_questions(id),
  selected_option_key text,
  is_flagged boolean NOT NULL DEFAULT false,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS result_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  examination_id uuid NOT NULL REFERENCES examinations(id),
  published_by uuid NOT NULL REFERENCES staff_accounts(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_staff_id uuid REFERENCES staff_accounts(id),
  actor_student_id uuid REFERENCES students(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  request_id text,
  ip_fingerprint bytea,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (actor_staff_id IS NOT NULL OR actor_student_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_students_cohort_status ON students(cohort_id, academic_status);
CREATE INDEX IF NOT EXISTS idx_identity_cases_status ON identity_enrollment_cases(status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_identity_evidence_case ON identity_evidence(enrollment_case_id);
CREATE INDEX IF NOT EXISTS idx_course_registrations_student ON course_registrations(student_id, status);
CREATE INDEX IF NOT EXISTS idx_course_offerings_semester ON course_offerings(semester_id, cohort_id);
CREATE INDEX IF NOT EXISTS idx_examinations_window ON examinations(status, opens_at, closes_at);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_student ON exam_attempts(student_id, examination_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at DESC);

COMMIT;
