-- Replace unsalted hashes of import rows with keyed fingerprints to prevent dictionary attacks.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM data_import_records) THEN
    RAISE EXCEPTION 'IMPORT_ROW_FINGERPRINTS_PRESENT: recompute keyed fingerprints from decrypted rows before migration 009';
  END IF;
END $$;

ALTER TABLE data_import_records
  RENAME COLUMN payload_sha256 TO payload_fingerprint;

COMMENT ON COLUMN data_import_records.payload_fingerprint IS
  '32-byte keyed HMAC fingerprint of the normalized row, using a dedicated secret key; never an unsalted hash of personal data.';

COMMIT;
