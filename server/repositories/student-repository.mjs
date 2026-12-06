/**
 * PostgreSQL read repository for exam eligibility.
 * Inject a trusted pg-compatible pool; never accept eligibility facts from clients.
 */
export function createStudentRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A trusted PostgreSQL-compatible pool is required.");
  }

  return {
    async listScopedStudents({ staffId, search = "", status = null, limit = 25, offset = 0 }) {
      if (typeof staffId !== "string" || !staffId ||
          typeof search !== "string" || search.length > 120 ||
          (status !== null && !["PENDING", "ACTIVE", "SUSPENDED", "GRADUATED", "WITHDRAWN"].includes(status)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw new TypeError("Invalid scoped student directory query.");
      }
      const result = await pool.query(`
        SELECT s.id AS student_id, s.student_number, s.academic_status,
          s.current_academic_year, co.code AS cohort_code, co.name AS cohort_name,
          p.name_en AS programme_name, d.name_en AS department_name,
          c.name_en AS college_name, c.id AS college_id, d.id AS department_id
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN colleges c ON c.id = d.college_id
        WHERE EXISTS (
          SELECT 1
          FROM staff_role_assignments sra
          JOIN role_permissions rp ON rp.role_id = sra.role_id
          JOIN permissions perm ON perm.id = rp.permission_id
          WHERE sra.staff_id = $1
            AND sra.revoked_at IS NULL
            AND perm.code = 'student.read'
            AND (
              (sra.college_id IS NULL AND sra.department_id IS NULL)
              OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                  AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
              OR (sra.department_id IS NULL AND sra.college_id = d.college_id)
            )
        )
          AND ($2 = '' OR s.student_number ILIKE '%' || $2 || '%'
            OR co.name ILIKE '%' || $2 || '%'
            OR p.name_en ILIKE '%' || $2 || '%'
            OR d.name_en ILIKE '%' || $2 || '%'
            OR c.name_en ILIKE '%' || $2 || '%')
          AND ($3::text IS NULL OR s.academic_status = $3)
        ORDER BY s.student_number ASC
        LIMIT $4 OFFSET $5
      `, [staffId, search.trim(), status, limit + 1, offset]);
      const rows = result.rows ?? [];
      return {
        items: rows.slice(0, limit).map((row) => ({
          studentId: row.student_id,
          studentNumber: row.student_number,
          academicStatus: row.academic_status,
          academicYearLevel: row.current_academic_year,
          cohortCode: row.cohort_code,
          cohortName: row.cohort_name,
          programmeName: row.programme_name,
          departmentName: row.department_name,
          collegeName: row.college_name,
          collegeId: row.college_id,
          departmentId: row.department_id
        })),
        limit,
        offset,
        hasMore: rows.length > limit
      };
    },

    async getScopedStudentRecord({ staffId, studentId }) {
      if (typeof staffId !== "string" || !staffId ||
          typeof studentId !== "string" || !/^[0-9a-f-]{36}$/i.test(studentId)) {
        throw new TypeError("Invalid scoped student record identifiers.");
      }
      const result = await pool.query(`
        SELECT s.id AS student_id, s.student_number, s.academic_status,
          s.current_academic_year, s.admitted_on, s.registration_method,
          co.code AS cohort_code, co.name AS cohort_name,
          p.name_en AS programme_name, d.name_en AS department_name,
          c.name_en AS college_name, c.id AS college_id, d.id AS department_id,
          COALESCE(identity_case.status, 'NOT_SUBMITTED') AS identity_status
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN colleges c ON c.id = d.college_id
        LEFT JOIN LATERAL (
          SELECT iec.status FROM identity_enrollment_cases iec
          WHERE iec.student_id = s.id
          ORDER BY iec.submitted_at DESC LIMIT 1
        ) identity_case ON true
        WHERE s.id = $2 AND EXISTS (
          SELECT 1
          FROM staff_role_assignments sra
          JOIN role_permissions rp ON rp.role_id = sra.role_id
          JOIN permissions perm ON perm.id = rp.permission_id
          WHERE sra.staff_id = $1 AND sra.revoked_at IS NULL
            AND perm.code = 'student.read'
            AND (
              (sra.college_id IS NULL AND sra.department_id IS NULL)
              OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                  AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
              OR (sra.department_id IS NULL AND sra.college_id = d.college_id)
            )
        )
        LIMIT 1
      `, [staffId, studentId]);
      const row = result.rows?.[0];
      if (!row) return null;

      const registrations = await pool.query(`
        SELECT course.code AS course_code, course.name_en AS course_name,
          course.academic_year_level, semester.name AS semester_name,
          academic_year.label AS academic_year, registration.status,
          registration.registered_at
        FROM course_registrations registration
        JOIN course_offerings offering ON offering.id = registration.course_offering_id
        JOIN courses course ON course.id = offering.course_id
        JOIN semesters semester ON semester.id = offering.semester_id
        JOIN academic_years academic_year ON academic_year.id = semester.academic_year_id
        WHERE registration.student_id = $1
        ORDER BY academic_year.starts_on DESC NULLS LAST, semester.starts_on DESC NULLS LAST,
          course.code ASC
        LIMIT 200
      `, [studentId]);

      const events = await pool.query(`
        SELECT event_type, effective_on, previous_year_level, new_year_level,
          previous_status, new_status, reason_code, recorded_at
        FROM student_academic_events
        WHERE student_id = $1
        ORDER BY effective_on DESC, recorded_at DESC
        LIMIT 100
      `, [studentId]);

      return {
        studentId: row.student_id,
        studentNumber: row.student_number,
        academicStatus: row.academic_status,
        academicYearLevel: row.current_academic_year,
        admittedOn: row.admitted_on,
        registrationMethod: row.registration_method,
        cohortCode: row.cohort_code,
        cohortName: row.cohort_name,
        programmeName: row.programme_name,
        departmentName: row.department_name,
        collegeName: row.college_name,
        collegeId: row.college_id,
        departmentId: row.department_id,
        identityStatus: row.identity_status,
        registrations: (registrations.rows ?? []).map(item => ({
          courseCode: item.course_code, courseName: item.course_name,
          academicYearLevel: item.academic_year_level, semesterName: item.semester_name,
          academicYear: item.academic_year, status: item.status, registeredAt: item.registered_at
        })),
        events: (events.rows ?? []).map(item => ({
          eventType: item.event_type, effectiveOn: item.effective_on,
          previousYearLevel: item.previous_year_level, newYearLevel: item.new_year_level,
          previousStatus: item.previous_status, newStatus: item.new_status,
          reasonCode: item.reason_code, recordedAt: item.recorded_at
        }))
      };
    },

    async getExamEligibilityRecord({ studentId, examinationId }) {
      if (!studentId || !examinationId) throw new TypeError("studentId and examinationId are required.");

      const result = await pool.query(`
        SELECT
          s.id AS student_id,
          s.academic_status,
          COALESCE(identity_case.status, 'NOT_VERIFIED') AS identity_status,
          CASE WHEN cr.status = 'REGISTERED' THEN 'REGISTERED' ELSE 'NOT_REGISTERED' END
            AS course_registration_status,
          CASE WHEN e.id IS NOT NULL THEN 'ASSIGNED' ELSE 'NOT_ASSIGNED' END
            AS exam_assignment_status,
          e.status AS exam_status,
          e.opens_at,
          e.closes_at,
          e.max_attempts,
          COUNT(a.id)::integer AS attempts_used
        FROM students s
        LEFT JOIN LATERAL (
          SELECT c.status
          FROM identity_enrollment_cases c
          WHERE c.student_id = s.id
          ORDER BY c.submitted_at DESC
          LIMIT 1
        ) identity_case ON true
        LEFT JOIN examinations e ON e.id = $2
        LEFT JOIN course_registrations cr
          ON cr.student_id = s.id
         AND cr.course_offering_id = e.course_offering_id
         AND cr.status = 'REGISTERED'
        LEFT JOIN exam_attempts a
          ON a.student_id = s.id
         AND a.examination_id = e.id
         AND a.status <> 'VOIDED'
        WHERE s.id = $1
        GROUP BY s.id, s.academic_status, identity_case.status, cr.status,
                 e.id, e.status, e.opens_at, e.closes_at, e.max_attempts
      `, [studentId, examinationId]);

      const row = result.rows?.[0];
      if (!row) return null;
      return {
        studentId: row.student_id,
        identityStatus: row.identity_status,
        academicStatus: row.academic_status,
        courseRegistrationStatus: row.course_registration_status,
        examAssignmentStatus: row.exam_assignment_status,
        examStatus: row.exam_status,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
        maxAttempts: row.max_attempts,
        attemptsUsed: row.attempts_used
      };
    }
  };
}
