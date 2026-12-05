/**
 * Result publication repository.
 * Callers MUST authorize result.publish/result.read before invoking these methods.
 * Student reads are publication-gated in SQL, not by UI visibility.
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
        JOIN students s ON s.id = a.student_id
        JOIN course_offerings co ON co.id = e.course_offering_id
        JOIN courses c ON c.id = co.course_id
        JOIN semesters sem ON sem.id = co.semester_id
        JOIN academic_years ay ON ay.id = sem.academic_year_id
        JOIN programmes p ON p.id = c.programme_id
        JOIN departments d ON d.id = p.department_id
        WHERE e.id = $1
      `, [examinationId]);
      return result.rows?.[0] ?? null;
    },

    async listPublishedResultsForStudent({ studentId }) {
      if (!studentId) throw new TypeError("studentId is required.");
      const result = await pool.query(`
        SELECT
          e.id AS examination_id,
          e.title AS examination_title,
          s.student_number,
          c.name_en AS course_name,
          co.name AS cohort_name,
          sem.name AS semester_name,
          ay.label AS academic_year,
          a.score,
          a.grade,
          a.submitted_at,
          a.graded_at,
          p.published_at
        FROM exam_attempts a
        JOIN examinations e ON e.id = a.examination_id
        JOIN course_offerings co ON co.id = e.course_offering_id
        JOIN courses c ON c.id = co.course_id
        JOIN result_publications p
          ON p.examination_id = e.id AND p.is_active = true
        WHERE a.student_id = $1
          AND a.status = 'GRADED'
        ORDER BY p.published_at DESC, e.title
      `, [studentId]);
      return result.rows ?? [];
    },

    async publishExamResults({ examinationId, publishedBy }) {
      if (!examinationId || !publishedBy) throw new TypeError("examinationId and publishedBy are required.");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const exam = await client.query(
          "SELECT id, status, closes_at FROM examinations WHERE id = $1 FOR UPDATE",
          [examinationId]
        );
        if (!exam.rows?.length) {
          const error = new Error("EXAM_NOT_FOUND");
          error.code = "EXAM_NOT_FOUND";
          throw error;
        }
        const examState = exam.rows[0];
        const closedByTime = examState.closes_at && new Date(examState.closes_at) <= new Date();
        if (!["CLOSED", "ARCHIVED"].includes(examState.status) && !closedByTime) {
          const error = new Error("EXAM_NOT_CLOSED");
          error.code = "EXAM_NOT_CLOSED";
          throw error;
        }
        if (closedByTime && !["CLOSED", "ARCHIVED"].includes(examState.status)) {
          await client.query("UPDATE examinations SET status = 'CLOSED' WHERE id = $1", [examinationId]);
        }

        const readiness = await client.query(`
          SELECT
            COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::integer AS in_progress,
            COUNT(*) FILTER (WHERE status IN ('SUBMITTED','AUTO_SUBMITTED'))::integer AS awaiting_grading,
            COUNT(*) FILTER (WHERE status = 'GRADED')::integer AS graded
          FROM exam_attempts
          WHERE examination_id = $1 AND status <> 'VOIDED'
        `, [examinationId]);
        const state = readiness.rows[0];
        if (state.in_progress > 0 || state.awaiting_grading > 0 || state.graded === 0) {
          const error = new Error("RESULTS_NOT_READY");
          error.code = "RESULTS_NOT_READY";
          throw error;
        }

        await client.query(
          "UPDATE result_publications SET is_active = false WHERE examination_id = $1 AND is_active = true",
          [examinationId]
        );
        const publication = await client.query(`
          INSERT INTO result_publications (examination_id, published_by, is_active)
          VALUES ($1, $2, true)
          RETURNING id, examination_id, published_by, published_at, is_active
        `, [examinationId, publishedBy]);
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id, metadata)
          VALUES ($1, 'RESULTS_PUBLISHED', 'EXAMINATION', $2, jsonb_build_object('publication_id', $3::text))
        `, [publishedBy, examinationId, publication.rows[0].id]);
        await client.query("COMMIT");
        return publication.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
