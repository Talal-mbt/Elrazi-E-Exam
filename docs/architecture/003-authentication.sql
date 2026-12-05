-- External identity provider mapping. Passwords and raw access tokens are never stored here.
BEGIN;
CREATE TABLE IF NOT EXISTS student_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
  issuer text NOT NULL,
  auth_subject text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  linked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, auth_subject)
);
CREATE INDEX IF NOT EXISTS idx_student_accounts_subject ON student_accounts(issuer, auth_subject) WHERE is_active = true;
ALTER TABLE staff_accounts ADD COLUMN IF NOT EXISTS auth_issuer text;
ALTER TABLE staff_role_assignments ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
INSERT INTO permissions (code, description) VALUES
  ('exam.grade', 'Grade submitted examination attempts on the server')
ON CONFLICT (code) DO NOTHING;
-- Existing staff auth_subject values must be migrated to a trusted issuer before enabling OIDC login.
COMMIT;
