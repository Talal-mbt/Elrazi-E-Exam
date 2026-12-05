-- Synthetic, disposable Elrazi E-Exam reference dataset.
-- Exactly 12,000 fictional students across eight undergraduate programme models.
-- Do not use in a production database. Run only through the guarded demo seeder.
BEGIN;

CREATE TEMP TABLE demo_programmes (
  code text PRIMARY KEY,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  duration_years smallint NOT NULL,
  duration_is_provisional boolean NOT NULL,
  duration_source text NOT NULL,
  students_per_intake integer NOT NULL
) ON COMMIT DROP;

INSERT INTO demo_programmes VALUES
 ('DEMO-MED','الطب البشري','Medicine',5,false,'2023 Sudan Higher Education admission guide; verify current university plan',300),
 ('DEMO-DEN','طب وجراحة الأسنان','Dentistry',5,false,'2023 Sudan Higher Education admission guide; verify current university plan',300),
 ('DEMO-PHA','الصيدلة','Pharmacy',5,false,'2023 Sudan Higher Education admission guide; verify current university plan',300),
 ('DEMO-LAB','علوم المختبرات الطبية','Medical Laboratory Sciences',4,false,'2023 Sudan Higher Education admission guide; verify current university plan',375),
 ('DEMO-IT','تقنية المعلومات','Information Technology',4,false,'2023 Sudan Higher Education admission guide; verify current university plan',375),
 ('DEMO-BUS','إدارة الأعمال','Business Administration',4,false,'2023 Sudan Higher Education admission guide; verify current university plan',375),
 ('DEMO-RAD','علوم الأشعة الطبية','Medical Radiologic Sciences',4,true,'Provisional demo duration; current registrar confirmation required',375),
 ('DEMO-DT','تقنية الأسنان','Dental Technology',4,true,'Provisional demo duration; current registrar confirmation required',375);

-- Faculties/colleges.
INSERT INTO colleges (id, code, name_ar, name_en, is_active, is_demo)
SELECT md5('college:'||p.code)::uuid, p.code, p.name_ar, p.name_en, true, true
FROM demo_programmes p
ON CONFLICT (id) DO UPDATE SET name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en, is_demo=true, is_active=true;

-- Graduate studies is represented as a college in the catalogue, but has no invented
-- postgraduate programme or student cohort until the registrar supplies those records.
INSERT INTO colleges (id, code, name_ar, name_en, is_active, is_demo)
VALUES (md5('college:DEMO-GRAD')::uuid, 'DEMO-GRAD',
        'كلية الدراسات العليا والبحث العلمي', 'College of Graduate Studies and Scientific Research', true, true)
ON CONFLICT (id) DO UPDATE SET is_demo=true, is_active=true;

-- One demo department and one demo programme per college. Real structures can later have
-- multiple departments/programmes without changing this data model.
INSERT INTO departments (id, college_id, code, name_ar, name_en, is_active, is_demo)
SELECT md5('department:'||p.code)::uuid, c.id, p.code||'-DEPT',
       'القسم التجريبي - '||p.name_ar, 'Demo Department - '||p.name_en, true, true
FROM demo_programmes p JOIN colleges c ON c.code=p.code
ON CONFLICT (id) DO UPDATE SET name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en, is_demo=true, is_active=true;

INSERT INTO programmes (id, department_id, code, name_ar, name_en, duration_years,
                        duration_is_provisional, duration_source, award_level, study_mode, is_active, is_demo)
SELECT md5('programme:'||p.code)::uuid, d.id, p.code||'-BSC', p.name_ar, p.name_en,
       p.duration_years, p.duration_is_provisional, p.duration_source, 'BACHELOR', 'REGULAR', true, true
FROM demo_programmes p
JOIN departments d ON d.code=p.code||'-DEPT'
ON CONFLICT (id) DO UPDATE SET
  name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en,
  duration_years=EXCLUDED.duration_years,
  duration_is_provisional=EXCLUDED.duration_is_provisional,
  duration_source=EXCLUDED.duration_source, is_demo=true, is_active=true;

-- Each programme receives a draft demo curriculum version and a generic track.
-- Actual tracks and approved curriculum versions will be loaded from the registrar.
INSERT INTO programme_curricula (id, programme_id, version_code, effective_from, status, is_demo)
SELECT md5('curriculum:'||p.code||':DEMO-V1')::uuid, pr.id, 'DEMO-V1',
       DATE '2022-09-01', 'DRAFT', true
FROM demo_programmes p
JOIN programmes pr ON pr.code=p.code||'-BSC'
ON CONFLICT (id) DO UPDATE SET status='DRAFT', is_demo=true;

INSERT INTO programme_specializations (id, programme_id, code, name_ar, name_en, is_active, is_demo)
SELECT md5('specialization:'||p.code||':GENERAL')::uuid, pr.id, 'GENERAL',
       'المسار العام التجريبي', 'Demo general track', true, true
FROM demo_programmes p
JOIN programmes pr ON pr.code=p.code||'-BSC'
ON CONFLICT (id) DO UPDATE SET name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en, is_demo=true, is_active=true;

INSERT INTO departments (id, college_id, code, name_ar, name_en, is_active, is_demo)
VALUES (md5('department:DEMO-GRAD')::uuid, md5('college:DEMO-GRAD')::uuid,
        'DEMO-GRAD-DEPT', 'قسم الدراسات العليا التجريبي', 'Demo Graduate Studies Department', true, true)
ON CONFLICT (id) DO UPDATE SET is_demo=true, is_active=true;

-- Five-year programmes receive 2022-2026 cohorts; four-year programmes receive 2023-2026.
INSERT INTO cohorts (id, programme_id, curriculum_id, code, name, admission_year, is_active, is_demo)
SELECT md5('cohort:'||p.code||':'||y.admission_year)::uuid,
       pr.id, cur.id, p.code||'-'||y.admission_year,
       'Demo intake '||y.admission_year||' - '||p.name_en,
       y.admission_year, true, true
FROM demo_programmes p
JOIN programmes pr ON pr.code=p.code||'-BSC'
JOIN programme_curricula cur ON cur.programme_id=pr.id AND cur.version_code='DEMO-V1'
CROSS JOIN LATERAL generate_series(2026-p.duration_years+1, 2026) AS y(admission_year)
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, curriculum_id=EXCLUDED.curriculum_id, is_demo=true, is_active=true;

-- Academic years and two semesters per year, 2022/23 through 2026/27.
INSERT INTO academic_years (id, label, starts_on, ends_on, is_current, is_demo)
SELECT md5('academic-year:'||y)::uuid, y||'/'||(y+1),
       make_date(y,9,1), make_date(y+1,8,31), y=2026, true
FROM generate_series(2022,2026) AS years(y)
ON CONFLICT (id) DO UPDATE SET is_current=EXCLUDED.is_current, is_demo=true;

INSERT INTO semesters (id, academic_year_id, code, name, starts_on, ends_on, is_current, is_demo)
SELECT md5('semester:'||y||':'||s.code)::uuid, ay.id, s.code, s.name,
       s.start_date, s.end_date, y=2026 AND s.code='S1', true
FROM generate_series(2022,2026) AS years(y)
JOIN academic_years ay ON ay.label=y::text||'/'||(y+1)::text
CROSS JOIN LATERAL (VALUES
  ('S1','Semester 1', make_date(y,9,1), make_date(y+1,1,31)),
  ('S2','Semester 2', make_date(y+1,2,1), make_date(y+1,6,30))
) AS s(code,name,start_date,end_date)
ON CONFLICT (id) DO UPDATE SET is_current=EXCLUDED.is_current, is_demo=true;

-- Four synthetic courses per academic year level. Course codes are intentionally marked DEMO.
INSERT INTO courses (id, programme_id, curriculum_id, specialization_id, code, name_ar, name_en,
                      academic_year_level, credit_hours, is_core, is_active, is_demo)
SELECT md5('course:'||p.code||':'||lvl||':'||n)::uuid, pr.id, cur.id, spec.id,
       p.code||'-Y'||lvl||'-C'||lpad(n::text,2,'0'),
       'مقرر تجريبي '||lvl||' - '||n||' - '||p.name_ar,
       'Demo Course '||lvl||'.'||n||' - '||p.name_en,
       lvl, 3.0, true, true, true
FROM demo_programmes p
JOIN programmes pr ON pr.code=p.code||'-BSC'
JOIN programme_curricula cur ON cur.programme_id=pr.id AND cur.version_code='DEMO-V1'
JOIN programme_specializations spec ON spec.programme_id=pr.id AND spec.code='GENERAL'
CROSS JOIN LATERAL generate_series(1,p.duration_years) AS levels(lvl)
CROSS JOIN generate_series(1,4) AS courses(n)
ON CONFLICT (id) DO UPDATE SET
  curriculum_id=EXCLUDED.curriculum_id, specialization_id=EXCLUDED.specialization_id,
  name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en,
  credit_hours=EXCLUDED.credit_hours, is_demo=true, is_active=true;

-- Course offerings across the correct historical academic years and both semesters.
INSERT INTO course_offerings (id, course_id, semester_id, cohort_id, is_demo)
SELECT md5('offering:'||co.code||':'||cr.code||':'||ay.label||':'||sm.code)::uuid,
       cr.id, sm.id, co.id, true
FROM cohorts co
JOIN programmes pr ON pr.id=co.programme_id
JOIN courses cr ON cr.programme_id=pr.id
  AND cr.academic_year_level <= (2026-co.admission_year+1)
JOIN academic_years ay ON ay.label=(co.admission_year+cr.academic_year_level-1)::text||'/'||
  (co.admission_year+cr.academic_year_level)::text
JOIN semesters sm ON sm.academic_year_id=ay.id
ON CONFLICT (id) DO NOTHING;

-- Exactly 1,500 students per programme: 300 per intake for five-year programmes,
-- 375 per intake for four-year programmes. Names and identity documents are deliberately absent.
WITH student_rows AS (
  SELECT p.code, co.id AS cohort_id, co.admission_year,
         (2026-co.admission_year+1)::smallint AS year_level,
         g.student_seq,
         p.code||'-'||co.admission_year||'-'||lpad(g.student_seq::text,4,'0') AS student_number
  FROM demo_programmes p
  JOIN programmes pr ON pr.code=p.code||'-BSC'
  JOIN cohorts co ON co.programme_id=pr.id
  CROSS JOIN LATERAL generate_series(1,p.students_per_intake) AS g(student_seq)
)
INSERT INTO students (id, student_number, cohort_id, current_academic_year, academic_status, is_demo, registration_method)
SELECT md5('student:'||code||':'||student_number)::uuid,
       student_number, cohort_id, year_level,
       CASE WHEN student_seq % 101=0 THEN 'SUSPENDED' ELSE 'ACTIVE' END,
       true, 'SYSTEM'
FROM student_rows
ON CONFLICT (id) DO UPDATE SET
  cohort_id=EXCLUDED.cohort_id,
  current_academic_year=EXCLUDED.current_academic_year,
  academic_status=EXCLUDED.academic_status,
  is_demo=true;

-- One immutable academic-history row for every year each synthetic student has completed,
-- plus the current year. This gives the progression/reporting screens real demo history.
INSERT INTO student_academic_history
  (id, student_id, cohort_id, academic_year_level, semester_id, academic_status,
   valid_from, valid_until, source_reference, is_demo)
SELECT md5('history:'||st.student_number||':'||yr.study_year)::uuid,
       st.id, st.cohort_id, (yr.study_year-co.admission_year+1)::smallint,
       sm.id,
       CASE
         WHEN yr.study_year < 2026 THEN 'PROMOTED'
         WHEN st.academic_status='SUSPENDED' THEN 'SUSPENDED'
         ELSE 'ACTIVE'
       END,
       make_date(yr.study_year,9,1),
       CASE WHEN yr.study_year < 2026 THEN make_date(yr.study_year+1,8,31) ELSE NULL END,
       'DEMO-SEED-v1', true
FROM students st
JOIN cohorts co ON co.id=st.cohort_id
CROSS JOIN LATERAL generate_series(co.admission_year,2026) AS yr(study_year)
JOIN semesters sm ON sm.code='S1'
JOIN academic_years ay ON ay.id=sm.academic_year_id
  AND ay.label=yr.study_year::text||'/'||(yr.study_year+1)::text
WHERE st.is_demo
ON CONFLICT (id) DO UPDATE SET
  academic_year_level=EXCLUDED.academic_year_level,
  semester_id=EXCLUDED.semester_id,
  academic_status=EXCLUDED.academic_status,
  valid_from=EXCLUDED.valid_from,
  valid_until=EXCLUDED.valid_until,
  is_demo=true;

-- Four current-semester course registrations per student.
INSERT INTO course_registrations (id, student_id, course_offering_id, status, is_demo)
SELECT md5('registration:'||st.student_number||':'||cr.code||':2026-S1')::uuid,
       st.id, off.id, 'REGISTERED', true
FROM students st
JOIN cohorts co ON co.id=st.cohort_id
JOIN programmes pr ON pr.id=co.programme_id
JOIN courses cr ON cr.programme_id=pr.id AND cr.academic_year_level=st.current_academic_year
JOIN course_offerings off ON off.course_id=cr.id AND off.cohort_id=co.id
JOIN semesters sm ON sm.id=off.semester_id AND sm.code='S1'
JOIN academic_years ay ON ay.id=sm.academic_year_id AND ay.label='2026/2027'
WHERE st.is_demo
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE actual_count integer;
BEGIN
  SELECT count(*) INTO actual_count FROM students WHERE is_demo=true;
  IF actual_count <> 12000 THEN
    RAISE EXCEPTION 'DEMO_DATASET_COUNT_MISMATCH: expected 12000 students, found %', actual_count;
  END IF;
END $$;

INSERT INTO demo_dataset_registry (seed_key, version, expected_students, actual_students, metadata, refreshed_at)
SELECT 'ELRAZI-12000-STUDENTS', '1.0.0', 12000, count(*),
       jsonb_build_object(
         'synthetic_only', true,
         'programmes', (SELECT count(*) FROM programmes WHERE is_demo=true),
         'curricula', (SELECT count(*) FROM programme_curricula WHERE is_demo=true),
         'specializations', (SELECT count(*) FROM programme_specializations WHERE is_demo=true),
         'colleges', (SELECT count(*) FROM colleges WHERE is_demo=true),
         'cohorts', (SELECT count(*) FROM cohorts WHERE is_demo=true),
         'courses', (SELECT count(*) FROM courses WHERE is_demo=true),
         'course_offerings', (SELECT count(*) FROM course_offerings WHERE is_demo=true),
         'registrations', (SELECT count(*) FROM course_registrations WHERE is_demo=true),
         'duration_provisional_programmes', (SELECT count(*) FROM programmes WHERE is_demo=true AND duration_is_provisional=true)
       ), now()
FROM students WHERE is_demo=true
ON CONFLICT (seed_key) DO UPDATE SET
  version=EXCLUDED.version, expected_students=EXCLUDED.expected_students,
  actual_students=EXCLUDED.actual_students, metadata=EXCLUDED.metadata,
  refreshed_at=EXCLUDED.refreshed_at;

COMMIT;
