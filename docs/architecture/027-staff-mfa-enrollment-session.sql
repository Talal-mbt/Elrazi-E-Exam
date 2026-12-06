-- Allow a narrowly restricted session state used only to complete mandatory staff MFA enrollment.
BEGIN;

ALTER TABLE identity_sessions
  DROP CONSTRAINT IF EXISTS identity_sessions_auth_level_check;

ALTER TABLE identity_sessions
  ADD CONSTRAINT identity_sessions_auth_level_check
  CHECK (auth_level IN ('PASSWORD', 'MFA', 'ENROLLMENT'));

COMMENT ON COLUMN identity_sessions.auth_level IS
  'PASSWORD for student sessions, MFA for fully authenticated staff sessions, ENROLLMENT for staff sessions restricted to password change and TOTP enrollment only.';

COMMIT;
