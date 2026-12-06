-- Default exam-operation roles are a permission vocabulary, not automatic assignments.
-- Every role remains assignable only within the creating administrator's own scope and
-- permission ceiling. Protected staff/security permissions are intentionally excluded.
BEGIN;

INSERT INTO roles (code, name, description) VALUES
  ('EXAM_QUESTION_AUTHOR', 'Question Author', 'Create and import draft questions within an assigned course scope.'),
  ('EXAM_QUESTION_REVIEWER', 'Question Reviewer', 'Review and approve questions independently within an assigned scope.'),
  ('EXAM_COORDINATOR', 'Examination Coordinator', 'Prepare, schedule, close and monitor examinations within an assigned scope.'),
  ('EXAM_INVIGILATOR', 'Examination Invigilator', 'Monitor active examination sessions within an assigned scope.'),
  ('EXAM_RESULTS_REVIEWER', 'Results Reviewer', 'Review closed examination results and request justified adjustments.'),
  ('EXAM_RESULTS_APPROVER', 'Results Approver', 'Approve eligible result adjustments and publish completed examination results.'),
  ('EXAM_IDENTITY_REVIEWER', 'Identity Reviewer', 'Review student identity cases and access authorized private evidence.'),
  ('EXAM_STUDENT_READER', 'Student Directory Reader', 'Read the minimum student information required for exam operations.'),
  ('EXAM_AUDIT_READER', 'Audit Reader', 'Read authorized audit records within an assigned scope.')
ON CONFLICT (code) DO NOTHING;

WITH desired(role_code, permission_code) AS (
  VALUES
    ('EXAM_QUESTION_AUTHOR', 'question.read'),
    ('EXAM_QUESTION_AUTHOR', 'question.write'),
    ('EXAM_QUESTION_AUTHOR', 'question.import'),
    ('EXAM_QUESTION_REVIEWER', 'question.read'),
    ('EXAM_QUESTION_REVIEWER', 'question.approve'),
    ('EXAM_COORDINATOR', 'question.read'),
    ('EXAM_COORDINATOR', 'exam.create'),
    ('EXAM_COORDINATOR', 'exam.close'),
    ('EXAM_COORDINATOR', 'exam.monitor'),
    ('EXAM_INVIGILATOR', 'exam.monitor'),
    ('EXAM_RESULTS_REVIEWER', 'result.read'),
    ('EXAM_RESULTS_REVIEWER', 'result.adjust.request'),
    ('EXAM_RESULTS_REVIEWER', 'report.export'),
    ('EXAM_RESULTS_APPROVER', 'result.read'),
    ('EXAM_RESULTS_APPROVER', 'result.adjust.approve'),
    ('EXAM_RESULTS_APPROVER', 'result.publish'),
    ('EXAM_RESULTS_APPROVER', 'report.export'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.read'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.review'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.evidence.view'),
    ('EXAM_STUDENT_READER', 'student.read'),
    ('EXAM_AUDIT_READER', 'audit.read')
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
FROM desired
JOIN roles role ON role.code = desired.role_code
JOIN permissions permission ON permission.code = desired.permission_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Fail migration if any expected role is missing or has an incomplete permission map.
DO $$
DECLARE
  expected_count integer;
  actual_count integer;
  total_count integer;
BEGIN
  SELECT COUNT(*) INTO expected_count
  FROM (VALUES
    ('EXAM_QUESTION_AUTHOR', 'question.read'),
    ('EXAM_QUESTION_AUTHOR', 'question.write'),
    ('EXAM_QUESTION_AUTHOR', 'question.import'),
    ('EXAM_QUESTION_REVIEWER', 'question.read'),
    ('EXAM_QUESTION_REVIEWER', 'question.approve'),
    ('EXAM_COORDINATOR', 'question.read'),
    ('EXAM_COORDINATOR', 'exam.create'),
    ('EXAM_COORDINATOR', 'exam.close'),
    ('EXAM_COORDINATOR', 'exam.monitor'),
    ('EXAM_INVIGILATOR', 'exam.monitor'),
    ('EXAM_RESULTS_REVIEWER', 'result.read'),
    ('EXAM_RESULTS_REVIEWER', 'result.adjust.request'),
    ('EXAM_RESULTS_REVIEWER', 'report.export'),
    ('EXAM_RESULTS_APPROVER', 'result.read'),
    ('EXAM_RESULTS_APPROVER', 'result.adjust.approve'),
    ('EXAM_RESULTS_APPROVER', 'result.publish'),
    ('EXAM_RESULTS_APPROVER', 'report.export'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.read'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.review'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.evidence.view'),
    ('EXAM_STUDENT_READER', 'student.read'),
    ('EXAM_AUDIT_READER', 'audit.read')
  ) AS expected(role_code, permission_code);

  SELECT COUNT(*) INTO actual_count
  FROM (VALUES
    ('EXAM_QUESTION_AUTHOR', 'question.read'),
    ('EXAM_QUESTION_AUTHOR', 'question.write'),
    ('EXAM_QUESTION_AUTHOR', 'question.import'),
    ('EXAM_QUESTION_REVIEWER', 'question.read'),
    ('EXAM_QUESTION_REVIEWER', 'question.approve'),
    ('EXAM_COORDINATOR', 'question.read'),
    ('EXAM_COORDINATOR', 'exam.create'),
    ('EXAM_COORDINATOR', 'exam.close'),
    ('EXAM_COORDINATOR', 'exam.monitor'),
    ('EXAM_INVIGILATOR', 'exam.monitor'),
    ('EXAM_RESULTS_REVIEWER', 'result.read'),
    ('EXAM_RESULTS_REVIEWER', 'result.adjust.request'),
    ('EXAM_RESULTS_REVIEWER', 'report.export'),
    ('EXAM_RESULTS_APPROVER', 'result.read'),
    ('EXAM_RESULTS_APPROVER', 'result.adjust.approve'),
    ('EXAM_RESULTS_APPROVER', 'result.publish'),
    ('EXAM_RESULTS_APPROVER', 'report.export'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.read'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.case.review'),
    ('EXAM_IDENTITY_REVIEWER', 'identity.evidence.view'),
    ('EXAM_STUDENT_READER', 'student.read'),
    ('EXAM_AUDIT_READER', 'audit.read')
  ) AS expected(role_code, permission_code)
  JOIN roles role ON role.code = expected.role_code
  JOIN permissions permission ON permission.code = expected.permission_code
  JOIN role_permissions mapping ON mapping.role_id = role.id AND mapping.permission_id = permission.id;

  SELECT COUNT(*) INTO total_count
  FROM role_permissions mapping
  JOIN roles role ON role.id = mapping.role_id
  WHERE role.code IN (
    'EXAM_QUESTION_AUTHOR', 'EXAM_QUESTION_REVIEWER', 'EXAM_COORDINATOR',
    'EXAM_INVIGILATOR', 'EXAM_RESULTS_REVIEWER', 'EXAM_RESULTS_APPROVER',
    'EXAM_IDENTITY_REVIEWER', 'EXAM_STUDENT_READER', 'EXAM_AUDIT_READER'
  );

  IF actual_count <> expected_count OR total_count <> expected_count THEN
    RAISE EXCEPTION 'DEFAULT_EXAM_ROLE_PERMISSION_CATALOG_INCOMPLETE expected %, matched %, total %',
      expected_count, actual_count, total_count;
  END IF;
END;
$$;

COMMIT;
