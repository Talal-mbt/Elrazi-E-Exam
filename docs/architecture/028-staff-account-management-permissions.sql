-- Explicit least-privilege capabilities for staff account lifecycle management.
-- This migration defines capabilities only; it deliberately grants none to existing roles.
BEGIN;

INSERT INTO permissions (code, description) VALUES
  ('staff.manage', 'Invite and manage staff identity accounts within explicitly authorized scope'),
  ('staff.roles.manage', 'Assign and revoke staff roles only within permissions and scope held by the actor'),
  ('security.admin', 'Perform platform security administration through the operator-controlled bootstrap and guarded security workflows')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

COMMIT;
