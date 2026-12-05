-- Add independent review decisions to the encrypted import lifecycle.
BEGIN;

ALTER TABLE data_import_batches
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES staff_accounts(id),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_note text;

ALTER TABLE data_import_batches
  DROP CONSTRAINT IF EXISTS data_import_batches_status_check;
ALTER TABLE data_import_batches
  ADD CONSTRAINT data_import_batches_status_check
  CHECK (status IN (
    'CREATED','STAGED','VALIDATING','VALIDATED','APPROVED','REJECTED',
    'COMMITTING','COMMITTED','FAILED','CANCELLED'
  ));

ALTER TABLE data_import_batches
  DROP CONSTRAINT IF EXISTS data_import_batches_review_consistency_check;
ALTER TABLE data_import_batches
  ADD CONSTRAINT data_import_batches_review_consistency_check
  CHECK (
    (approved_by IS NULL AND approved_at IS NULL) OR
    (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approved_by <> created_by)
  );

ALTER TABLE data_import_batches
  DROP CONSTRAINT IF EXISTS data_import_batches_review_note_check;
ALTER TABLE data_import_batches
  ADD CONSTRAINT data_import_batches_review_note_check
  CHECK (review_note IS NULL OR length(review_note) BETWEEN 1 AND 500);

ALTER TABLE data_import_events
  DROP CONSTRAINT IF EXISTS data_import_events_event_type_check;
ALTER TABLE data_import_events
  ADD CONSTRAINT data_import_events_event_type_check
  CHECK (event_type IN (
    'CREATED','STAGED','VALIDATION_STARTED','VALIDATED',
    'APPROVED','REJECTED','COMMIT_STARTED','COMMITTED','FAILED','CANCELLED'
  ));

CREATE INDEX IF NOT EXISTS idx_import_batches_review
  ON data_import_batches(status, approved_at DESC);

COMMIT;
