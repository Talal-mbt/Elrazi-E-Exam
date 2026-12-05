/**
 * PostgreSQL read repository for exam eligibility.
 * Inject a trusted pg-compatible pool; never accept eligibility facts from clients.
 */
export function createStudentRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A trusted PostgreSQL-compatible pool is required.");
  }

  return {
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
