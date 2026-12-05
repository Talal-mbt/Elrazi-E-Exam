/**
 * Private administrative result repository.
 * Student result reads are deliberately not implemented.
 */
export function createResultRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  }

  return {
    async getExamScope({ examinationId }) {
      const result = await pool.query(`
        SELECT d.college_id, d.id AS department_id
        FROM examinations e
        JOIN course_offerings co ON co.id = e.course_offering_id
        JOIN courses c ON c.id = co.course_id
        JOIN programmes p ON p.id = c.programme_id
        JOIN departments d ON d.id = p.department_id
        WHERE e.id = $1
      `, [examinationId]);
      return result.rows?.[0] ?? null;
    },

    async listResultsForAdmin({ examinationId }) {
      if (!examinationId) throw new TypeError("examinationId is required.");
      const exam = await pool.query(`
        SELECT id, title, status, closes_at,
          (closes_at IS NOT NULL AND closes_at <= now()) AS closed_by_time
        FROM examinations
        WHERE id = $1
      `, [examinationId]);
      if (!exam.rows?.length) {
        const error = new Error("EXAM_NOT_FOUND");
        error.code = "EXAM_NOT_FOUND";
        throw error;
      }
      const current = exam.rows[0];
      if (!["CLOSED", "ARCHIVED"].includes(current.status) && current.closed_by_time !== true) {
        const error = new Error("EXAM_NOT_CLOSED");
        error.code = "EXAM_NOT_CLOSED";
        throw error;
      }
      const readiness = await pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::integer AS in_progress,
          COUNT(*) FILTER (WHERE status IN ('SUBMITTED','AUTO_SUBMITTED'))::integer AS awaiting_grading,
          COUNT(*) FILTER (WHERE status = 'GRADED')::integer AS graded
        FROM exam_attempts
        WHERE examination_id = $1 AND status <> 'VOIDED'
      `, [examinationId]);
      const state = readiness.rows?.[0] ?? {};
      if (Number(state.in_progress ?? 0) > 0 || Number(state.awaiting_grading ?? 0) > 0) {
        const error = new Error("RESULTS_NOT_READY");
        error.code = "RESULTS_NOT_READY";
        throw error;
      }
      const rows = await pool.query(`
        SELECT
          a.id AS attempt_id,
          s.student_number,
          a.attempt_number,
          a.status,
          a.score,
          a.grade,
          a.submitted_at,
          a.graded_at
        FROM exam_attempts a
        JOIN students s ON s.id = a.student_id
        WHERE a.examination_id = $1
          AND a.status = 'GRADED'
        ORDER BY s.student_number, a.attempt_number
      `, [examinationId]);
      return {
        examination: { id: current.id, title: current.title, status: current.status },
        readiness: {
          inProgress: Number(state.in_progress ?? 0),
          awaitingGrading: Number(state.awaiting_grading ?? 0),
          graded: Number(state.graded ?? 0)
        },
        results: rows.rows ?? []
      };
    }
  };
}
