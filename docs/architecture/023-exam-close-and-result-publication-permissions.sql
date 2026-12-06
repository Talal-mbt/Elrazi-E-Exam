-- Separate examination closure, grading and student result publication permissions.
-- Assign these permissions only to explicitly approved university roles.
BEGIN;
INSERT INTO permissions (code, description) VALUES
  ('exam.close', 'Close scheduled or open examinations after active attempts have ended'),
  ('result.publish', 'Approve and publish fully graded examination results to eligible students')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;
COMMIT;
