-- One-time, operator-controlled bootstrap of the first Elrazi security administrator.
-- No staff account is created and no privileged role is assigned by migration execution.
BEGIN;

INSERT INTO roles (code, name, description)
VALUES (
  'ELRAZI_SECURITY_ADMIN',
  'Elrazi Security Administrator',
  'Protected global role used only by the one-time operator bootstrap and audited break-glass recovery.'
)
ON CONFLICT (code) DO NOTHING;

-- This protected role receives the complete permission vocabulary installed so far.
-- The bootstrap routine verifies that the mapping is complete before assigning it.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'ELRAZI_SECURITY_ADMIN'
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS security_bootstrap_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  bootstrap_version smallint NOT NULL DEFAULT 1 CHECK (bootstrap_version = 1),
  bootstrapped_at timestamptz NOT NULL DEFAULT now(),
  bootstrapped_staff_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  bootstrapped_identity_account_id uuid NOT NULL REFERENCES identity_accounts(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL UNIQUE
);

CREATE OR REPLACE FUNCTION public.reject_security_bootstrap_state_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'SECURITY_BOOTSTRAP_STATE_IS_IMMUTABLE'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS security_bootstrap_state_immutable ON security_bootstrap_state;
CREATE TRIGGER security_bootstrap_state_immutable
BEFORE UPDATE OR DELETE ON security_bootstrap_state
FOR EACH ROW EXECUTE FUNCTION public.reject_security_bootstrap_state_mutation();

REVOKE ALL ON security_bootstrap_state FROM PUBLIC;

COMMENT ON TABLE security_bootstrap_state IS
  'Immutable record proving the one-time initial security administrator bootstrap was consumed. It must never be reset by an application workflow.';

COMMIT;
