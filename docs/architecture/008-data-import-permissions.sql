-- Permission vocabulary for the controlled import workflow. Assign only to approved registry roles.
BEGIN;
INSERT INTO permissions (code, description) VALUES
  ('data.import.manage', 'Create and validate encrypted university data import batches'),
  ('data.import.approve', 'Approve validated university data imports for canonical commit')
ON CONFLICT (code) DO NOTHING;
COMMIT;
