-- Remove plaintext identity/OCR fields before real identity enrollment is enabled.
-- Existing non-null plaintext values stop this migration so they can be encrypted
-- under the approved key-management process before the legacy columns are removed.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM identity_enrollment_cases
    WHERE ocr_extracted_fields IS NOT NULL OR ocr_reviewed_fields IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'IDENTITY_OCR_PLAINTEXT_PRESENT: encrypt existing OCR fields before migration 007';
  END IF;
  IF EXISTS (
    SELECT 1 FROM student_identity_profiles
    WHERE date_of_birth IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'IDENTITY_DOB_PLAINTEXT_PRESENT: encrypt existing dates of birth before migration 007';
  END IF;
END $$;

ALTER TABLE identity_enrollment_cases
  ADD COLUMN IF NOT EXISTS ocr_extracted_fields_ciphertext bytea,
  ADD COLUMN IF NOT EXISTS ocr_reviewed_fields_ciphertext bytea,
  ADD COLUMN IF NOT EXISTS ocr_encryption_key_version text;

ALTER TABLE identity_enrollment_cases
  DROP COLUMN IF EXISTS ocr_extracted_fields,
  DROP COLUMN IF EXISTS ocr_reviewed_fields;

ALTER TABLE student_identity_profiles
  ADD COLUMN IF NOT EXISTS date_of_birth_ciphertext bytea;

ALTER TABLE student_identity_profiles
  DROP COLUMN IF EXISTS date_of_birth;

COMMENT ON COLUMN identity_enrollment_cases.ocr_extracted_fields_ciphertext IS
  'Application-encrypted OCR payload; plaintext OCR must never be persisted.';
COMMENT ON COLUMN identity_enrollment_cases.ocr_reviewed_fields_ciphertext IS
  'Application-encrypted reviewed OCR payload; plaintext OCR must never be persisted.';
COMMENT ON COLUMN student_identity_profiles.date_of_birth_ciphertext IS
  'Application-encrypted date of birth; plaintext date of birth must never be persisted.';

COMMIT;
