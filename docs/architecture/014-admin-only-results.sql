-- Results and question-bank records are private administrative data.
BEGIN;

INSERT INTO permissions (code, description)
VALUES
  (
    'result.read',
    'View examination results inside the protected Control Center after exam closure and complete grading'
  ),
  (
    'question.read',
    'View question-bank records within the assigned examination scope'
  )
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description;

COMMIT;
