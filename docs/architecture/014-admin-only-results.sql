-- Results are private administrative data. No student result publication permission is created.
BEGIN;

INSERT INTO permissions (code, description)
VALUES (
  'result.read',
  'View examination results inside the protected Control Center after exam closure and complete grading'
)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description;

COMMIT;
