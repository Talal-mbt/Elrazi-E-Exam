-- Scoped staff directory read permission.
BEGIN;
INSERT INTO permissions (code, description) VALUES
  ('staff.read', 'Read staff account directory within explicitly assigned university scope')
ON CONFLICT (code) DO NOTHING;
COMMIT;
