export function createAcademicRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return {
    async getStudentAcademicProfile({ studentId }) {
      const result = await pool.query(`
        SELECT s.id AS student_id, s.student_number, s.academic_status,
          c.name_ar AS college_name_ar, c.name_en AS college_name_en,
          d.name_ar AS department_name_ar, d.name_en AS department_name_en,
          p.name_ar AS programme_name_ar, p.name_en AS programme_name_en,
          co.name AS cohort_name, s.current_academic_year,
          sem.name AS current_semester, ay.label AS academic_year
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN colleges c ON c.id = d.college_id
        LEFT JOIN LATERAL (
          SELECT h.semester_id, h.academic_year_level
          FROM student_academic_history h
          WHERE h.student_id = s.id
            AND h.valid_from <= CURRENT_DATE
            AND (h.valid_until IS NULL OR h.valid_until >= CURRENT_DATE)
          ORDER BY h.valid_from DESC, h.recorded_at DESC
          LIMIT 1
        ) current_history ON true
        LEFT JOIN semesters sem ON sem.id = current_history.semester_id
        LEFT JOIN academic_years ay ON ay.id = sem.academic_year_id
        WHERE s.id = $1
      `, [studentId]);
      const student = result.rows?.[0];
      if (!student) return null;
      const courses = await pool.query(`
        SELECT c.id, c.name_ar, c.name_en, cr.status, sem.name AS semester
        FROM course_registrations cr
        JOIN course_offerings co ON co.id = cr.course_offering_id
        JOIN courses c ON c.id = co.course_id
        JOIN semesters sem ON sem.id = co.semester_id
        WHERE cr.student_id = $1 AND cr.status IN ('REGISTERED','COMPLETED')
        ORDER BY sem.starts_on DESC NULLS LAST, c.name_en
      `, [studentId]);
      return { ...student, courses: courses.rows ?? [] };
    },

    async listAvailableExaminations({ studentId, now = new Date() }) {
      const result = await pool.query(`
        SELECT e.id, e.title, c.name_en AS course_name,
          e.opens_at, e.closes_at, e.duration_seconds, e.max_attempts,
          e.status,
          GREATEST(e.max_attempts - COUNT(a.id)::integer, 0) AS attempts_remaining
        FROM students s
        JOIN student_identity_profiles sip ON sip.student_id = s.id
        JOIN course_registrations cr ON cr.student_id = s.id AND cr.status = 'REGISTERED'
        JOIN course_offerings co ON co.id = cr.course_offering_id
        JOIN courses c ON c.id = co.course_id
        JOIN examinations e ON e.course_offering_id = co.id
        LEFT JOIN exam_attempts a
          ON a.student_id = s.id AND a.examination_id = e.id AND a.status <> 'VOIDED'
        WHERE s.id = $1 AND s.academic_status = 'ACTIVE'
          AND sip.identity_verified_at IS NOT NULL
          AND e.status IN ('OPEN','SCHEDULED')
          AND (e.opens_at IS NULL OR e.opens_at <= $2)
          AND (e.closes_at IS NULL OR e.closes_at > $2)
        GROUP BY e.id, c.name_en
        HAVING COUNT(a.id) < e.max_attempts
        ORDER BY e.opens_at NULLS FIRST, e.title
      `, [studentId, now]);
      return result.rows ?? [];
    }
  };
}
