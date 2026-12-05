-- Extend the academic catalogue for degree levels, programme tracks and curriculum versions.
BEGIN;

ALTER TABLE programmes
  ADD COLUMN IF NOT EXISTS award_level text NOT NULL DEFAULT 'BACHELOR',
  ADD COLUMN IF NOT EXISTS study_mode text NOT NULL DEFAULT 'REGULAR',
  ADD COLUMN IF NOT EXISTS total_credit_hours numeric(7,2);

ALTER TABLE programmes
  DROP CONSTRAINT IF EXISTS programmes_award_level_check;
ALTER TABLE programmes
  ADD CONSTRAINT programmes_award_level_check
  CHECK (award_level IN ('BACHELOR','BACHELOR_HONOURS','DIPLOMA','POSTGRADUATE_CERTIFICATE','MASTERS','DOCTORATE','OTHER'));

ALTER TABLE programmes
  DROP CONSTRAINT IF EXISTS programmes_study_mode_check;
ALTER TABLE programmes
  ADD CONSTRAINT programmes_study_mode_check
  CHECK (study_mode IN ('REGULAR','DISTANCE','EVENING','BLENDED','OTHER'));

ALTER TABLE programmes
  DROP CONSTRAINT IF EXISTS programmes_credit_hours_check;
ALTER TABLE programmes
  ADD CONSTRAINT programmes_credit_hours_check
  CHECK (total_credit_hours IS NULL OR total_credit_hours > 0);

CREATE TABLE IF NOT EXISTS programme_curricula (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id uuid NOT NULL REFERENCES programmes(id),
  version_code text NOT NULL,
  effective_from date NOT NULL,
  effective_until date,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','APPROVED','RETIRED')),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, version_code),
  UNIQUE (id, programme_id),
  CHECK (effective_until IS NULL OR effective_until >= effective_from)
);

CREATE TABLE IF NOT EXISTS programme_specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id uuid NOT NULL REFERENCES programmes(id),
  code text NOT NULL,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, code),
  UNIQUE (id, programme_id)
);

ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS curriculum_id uuid;
ALTER TABLE cohorts
  DROP CONSTRAINT IF EXISTS cohorts_curriculum_programme_fk;
ALTER TABLE cohorts
  ADD CONSTRAINT cohorts_curriculum_programme_fk
  FOREIGN KEY (curriculum_id, programme_id)
  REFERENCES programme_curricula(id, programme_id);

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS curriculum_id uuid,
  ADD COLUMN IF NOT EXISTS specialization_id uuid,
  ADD COLUMN IF NOT EXISTS credit_hours numeric(4,1),
  ADD COLUMN IF NOT EXISTS is_core boolean NOT NULL DEFAULT true;

ALTER TABLE courses
  DROP CONSTRAINT IF EXISTS courses_curriculum_programme_fk;
ALTER TABLE courses
  ADD CONSTRAINT courses_curriculum_programme_fk
  FOREIGN KEY (curriculum_id, programme_id)
  REFERENCES programme_curricula(id, programme_id);

ALTER TABLE courses
  DROP CONSTRAINT IF EXISTS courses_specialization_programme_fk;
ALTER TABLE courses
  ADD CONSTRAINT courses_specialization_programme_fk
  FOREIGN KEY (specialization_id, programme_id)
  REFERENCES programme_specializations(id, programme_id);

ALTER TABLE courses
  DROP CONSTRAINT IF EXISTS courses_credit_hours_check;
ALTER TABLE courses
  ADD CONSTRAINT courses_credit_hours_check
  CHECK (credit_hours IS NULL OR credit_hours > 0);

CREATE INDEX IF NOT EXISTS idx_programme_curricula_programme
  ON programme_curricula(programme_id, status);
CREATE INDEX IF NOT EXISTS idx_programme_specializations_programme
  ON programme_specializations(programme_id, is_active);
CREATE INDEX IF NOT EXISTS idx_courses_curriculum_level
  ON courses(curriculum_id, academic_year_level);

COMMENT ON TABLE programme_curricula IS
  'Versioned approved or draft curriculum per programme; cohorts retain the curriculum they entered under.';
COMMENT ON TABLE programme_specializations IS
  'Programme tracks/specializations; course mapping is constrained to the same programme.';
COMMENT ON COLUMN cohorts.curriculum_id IS
  'Curriculum version assigned to this intake; preserves historical course-plan integrity.';

COMMIT;
