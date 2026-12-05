-- Encrypted staging area for later university-data migration.
-- Plain student names, IDs, identity documents and source rows MUST NOT be stored here.
BEGIN;

CREATE TABLE IF NOT EXISTS data_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN (
    'ACADEMIC_STRUCTURE','STUDENT','COURSE_REGISTRATION','QUESTION_BANK'
  )),
  source_filename text NOT NULL,
  source_sha256 bytea NOT NULL CHECK (octet_length(source_sha256) = 32),
  mapping_version text NOT NULL,
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED','STAGED','VALIDATING','VALIDATED','COMMITTING',
    'COMMITTED','FAILED','CANCELLED'
  )),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
  invalid_rows integer NOT NULL DEFAULT 0 CHECK (invalid_rows >= 0),
  created_by uuid NOT NULL REFERENCES staff_accounts(id),
  mapping_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  validation_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  validated_at timestamptz,
  committed_at timestamptz,
  CHECK (valid_rows + invalid_rows <= total_rows)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_import_batch_source_once
  ON data_import_batches(entity_type, source_sha256, mapping_version)
  WHERE status <> 'CANCELLED';
CREATE INDEX IF NOT EXISTS idx_import_batches_status
  ON data_import_batches(status, created_at DESC);

CREATE TABLE IF NOT EXISTS data_import_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES data_import_batches(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number > 0),
  payload_ciphertext bytea NOT NULL,
  encryption_nonce bytea NOT NULL,
  encryption_key_version text NOT NULL,
  payload_sha256 bytea NOT NULL CHECK (octet_length(payload_sha256) = 32),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','VALID','INVALID','IMPORTED')),
  -- Field names and error codes only; never echo source values or PII.
  field_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_record_id uuid,
  imported_at timestamptz,
  UNIQUE (batch_id, row_number),
  CHECK (jsonb_typeof(field_errors) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_import_records_batch_status
  ON data_import_records(batch_id, status, row_number);

CREATE TABLE IF NOT EXISTS data_import_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES data_import_batches(id) ON DELETE CASCADE,
  actor_staff_id uuid NOT NULL REFERENCES staff_accounts(id),
  event_type text NOT NULL CHECK (event_type IN (
    'CREATED','STAGED','VALIDATION_STARTED','VALIDATED',
    'COMMIT_STARTED','COMMITTED','FAILED','CANCELLED'
  )),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_events_batch
  ON data_import_events(batch_id, created_at);

COMMENT ON TABLE data_import_batches IS
  'Controlled staging batches for later university data migration; never official student records.';
COMMENT ON TABLE data_import_records IS
  'Encrypted source rows only. Application encryption and key management are mandatory before writes.';
COMMENT ON COLUMN data_import_records.field_errors IS
  'Safe validation codes and field identifiers only; must not contain source values or personal data.';

COMMIT;
