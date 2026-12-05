-- Disposable reference-only demo dataset. All codes and names are fictitious.
BEGIN;

INSERT INTO colleges (id, code, name_ar, name_en)
VALUES ('10000000-0000-4000-8000-000000000001', 'DEMO-MED', 'كلية تجريبية', 'Demo College')
ON CONFLICT (id) DO NOTHING;

INSERT INTO departments (id, college_id, code, name_ar, name_en)
VALUES ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
        'DEMO-GEN', 'قسم تجريبي', 'Demo Department')
ON CONFLICT (id) DO NOTHING;

INSERT INTO programmes (id, department_id, code, name_ar, name_en, duration_years)
VALUES ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
        'DEMO-PROG', 'برنامج تجريبي', 'Demo Programme', 5)
ON CONFLICT (id) DO NOTHING;

INSERT INTO cohorts (id, programme_id, code, name, admission_year)
VALUES ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
        'DEMO-COHORT-2026', 'Demo Cohort 2026', 2026)
ON CONFLICT (id) DO NOTHING;

INSERT INTO academic_years (id, label, starts_on, ends_on, is_current)
VALUES ('50000000-0000-4000-8000-000000000001', 'DEMO-2026-2027', DATE '2026-09-01', DATE '2027-08-31', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO semesters (id, academic_year_id, code, name, starts_on, ends_on, is_current)
VALUES ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
        'DEMO-S1', 'Demo Semester 1', DATE '2026-09-01', DATE '2027-01-31', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO courses (id, programme_id, code, name_ar, name_en, academic_year_level)
VALUES
 ('70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
  'DEMO-101', 'مقرر تجريبي 101', 'Demo Course 101', 1),
 ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
  'DEMO-102', 'مقرر تجريبي 102', 'Demo Course 102', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO course_offerings (id, course_id, semester_id, cohort_id)
VALUES
 ('80000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001',
  '60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001'),
 ('80000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002',
  '60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

COMMIT;
