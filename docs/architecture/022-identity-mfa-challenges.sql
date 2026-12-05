-- Elrazi Identity Core: MFA envelope metadata, replay protection and one-time challenges.
-- This is additive: migration 021 remains immutable and checksum-stable.
BEGIN;

ALTER TABLE identity_accounts
  ADD COLUMN IF NOT EXISTS mfa_secret_nonce bytea,
  ADD COLUMN IF NOT EXISTS mfa_secret_key_version text,
  ADD COLUMN IF NOT EXISTS mfa_last_accepted_step bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'identity_accounts_mfa_envelope_complete'
      AND conrelid = 'identity_accounts'::regclass
  ) THEN
    ALTER TABLE identity_accounts
      ADD CONSTRAINT identity_accounts_mfa_envelope_complete
      CHECK (
        (mfa_secret_ciphertext IS NULL AND mfa_secret_nonce IS NULL AND mfa_secret_key_version IS NULL)
        OR
        (mfa_secret_ciphertext IS NOT NULL AND mfa_secret_nonce IS NOT NULL
          AND octet_length(mfa_secret_nonce) = 12
          AND mfa_secret_key_version IS NOT NULL AND length(mfa_secret_key_version) > 0)
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'identity_accounts_mfa_enabled_requires_envelope'
      AND conrelid = 'identity_accounts'::regclass
  ) THEN
    ALTER TABLE identity_accounts
      ADD CONSTRAINT identity_accounts_mfa_enabled_requires_envelope
      CHECK (
        NOT mfa_enabled OR
        (mfa_secret_ciphertext IS NOT NULL AND mfa_secret_nonce IS NOT NULL
          AND mfa_secret_key_version IS NOT NULL)
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS identity_mfa_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES identity_accounts(id) ON DELETE CASCADE,
  challenge_hash bytea NOT NULL UNIQUE,
  challenge_type text NOT NULL CHECK (challenge_type IN ('LOGIN','ENROLL')),
  pending_secret_ciphertext bytea,
  pending_secret_nonce bytea,
  pending_secret_key_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 10),
  CHECK (expires_at > created_at),
  CHECK (
    (pending_secret_ciphertext IS NULL AND pending_secret_nonce IS NULL AND pending_secret_key_version IS NULL)
    OR
    (pending_secret_ciphertext IS NOT NULL AND pending_secret_nonce IS NOT NULL
      AND octet_length(pending_secret_nonce) = 12
      AND pending_secret_key_version IS NOT NULL AND length(pending_secret_key_version) > 0)
  ),
  CHECK (challenge_type <> 'ENROLL' OR pending_secret_ciphertext IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_identity_mfa_challenges_active
  ON identity_mfa_challenges(account_id, expires_at)
  WHERE consumed_at IS NULL;

REVOKE ALL ON identity_mfa_challenges FROM PUBLIC;

COMMENT ON TABLE identity_mfa_challenges IS
  'Short-lived one-time login/enrollment MFA challenges. Only SHA-256 challenge digests and encrypted pending TOTP envelopes are stored.';

COMMIT;
