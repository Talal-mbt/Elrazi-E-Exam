-- Elrazi Identity Core: first-party university authentication and session store.
-- This migration creates schema only. It does not create credentials or activate accounts.
BEGIN;

CREATE TABLE IF NOT EXISTS university_identity_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  university_name_ar text NOT NULL,
  university_name_en text NOT NULL,
  country_code char(2) NOT NULL,
  city text NOT NULL,
  timezone text NOT NULL,
  login_support_email text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO university_identity_config
  (singleton, university_name_ar, university_name_en, country_code, city, timezone)
VALUES
  (true, 'جامعة الرازي', 'Elrazi University', 'SD', 'Khartoum', 'Africa/Khartoum')
ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS identity_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type text NOT NULL CHECK (account_type IN ('STUDENT','STAFF')),
  login_identifier text NOT NULL,
  login_identifier_normalized text NOT NULL,
  password_hash text NOT NULL,
  student_id uuid REFERENCES students(id) ON DELETE RESTRICT,
  staff_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'INVITED'
    CHECK (status IN ('INVITED','ACTIVE','LOCKED','DISABLED')),
  must_change_password boolean NOT NULL DEFAULT true,
  failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until timestamptz,
  password_changed_at timestamptz,
  last_login_at timestamptz,
  mfa_required boolean NOT NULL DEFAULT false,
  mfa_enabled boolean NOT NULL DEFAULT false,
  mfa_secret_ciphertext bytea,
  mfa_recovery_hashes jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(mfa_recovery_hashes) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (account_type = 'STUDENT' AND student_id IS NOT NULL AND staff_id IS NULL)
    OR
    (account_type = 'STAFF' AND staff_id IS NOT NULL AND student_id IS NULL)
  ),
  CHECK (login_identifier_normalized = lower(btrim(login_identifier_normalized))),
  CHECK (NOT mfa_enabled OR mfa_secret_ciphertext IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_identity_accounts_login
  ON identity_accounts(login_identifier_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS uq_identity_accounts_student
  ON identity_accounts(student_id) WHERE student_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_identity_accounts_staff
  ON identity_accounts(staff_id) WHERE staff_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_identity_accounts_status
  ON identity_accounts(status, account_type);

CREATE TABLE IF NOT EXISTS identity_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES identity_accounts(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  csrf_token_hash bytea NOT NULL,
  auth_level text NOT NULL CHECK (auth_level IN ('PASSWORD','MFA')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason text,
  user_agent_fingerprint bytea,
  ip_fingerprint bytea,
  CHECK (idle_expires_at <= absolute_expires_at)
);
CREATE INDEX IF NOT EXISTS idx_identity_sessions_account
  ON identity_sessions(account_id, absolute_expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_identity_sessions_active
  ON identity_sessions(account_id, idle_expires_at, absolute_expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS identity_password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES identity_accounts(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  requested_by_fingerprint bytea
);
CREATE INDEX IF NOT EXISTS idx_identity_reset_account
  ON identity_password_reset_tokens(account_id, expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS identity_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_account_id uuid REFERENCES identity_accounts(id) ON DELETE SET NULL,
  target_account_id uuid REFERENCES identity_accounts(id) ON DELETE SET NULL,
  event_code text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('SUCCESS','DENIED','FAILURE')),
  request_id text,
  ip_fingerprint bytea,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_identity_audit_recent
  ON identity_audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_identity_audit_actor
  ON identity_audit_events(actor_account_id, created_at DESC);

-- Authentication data is never exposed to browser roles. Only the API's restricted
-- database role should receive explicit grants after deployment-specific role review.
REVOKE ALL ON university_identity_config, identity_accounts, identity_sessions,
  identity_password_reset_tokens, identity_audit_events FROM PUBLIC;

COMMENT ON TABLE identity_accounts IS
  'First-party Elrazi University identity accounts. Password hashes only; no plaintext passwords.';
COMMENT ON TABLE identity_sessions IS
  'Opaque server-side sessions. Only SHA-256 token/CSRF digests are stored.';
COMMENT ON TABLE identity_audit_events IS
  'Security audit events. Never store passwords, OTPs, session tokens or recovery codes in metadata.';

COMMIT;
