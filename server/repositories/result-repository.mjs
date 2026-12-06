/**
 * Private administrative result repository and student-visible published result reads.
 * A result is visible to a student only after an authorized publication record exists.
 */
export function createResultRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  }
  const fail = (code) => Object.assign(new Error(code), { code });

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
        FROM examinations WHERE id = $1
      `, [examinationId]);
      if (!exam.rows?.length) throw fail("EXAM_NOT_FOUND");
      const current = exam.rows[0];
      if (![ "CLOSED", "ARCHIVED" ].includes(current.status) && current.closed_by_time !== true) {
        throw fail("EXAM_NOT_CLOSED");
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
      const publication = await pool.query(`
        SELECT id, published_at, published_by
        FROM result_publications
        WHERE examination_id = $1 AND is_active = true
        ORDER BY published_at DESC LIMIT 1
      `, [examinationId]);
      const rows = await pool.query(`
        SELECT a.id AS attempt_id, s.student_number, a.attempt_number,
          a.status, a.score, a.grade, a.submitted_at, a.graded_at
        FROM exam_attempts a
        JOIN students s ON s.id = a.student_id
        WHERE a.examination_id = $1 AND a.status = 'GRADED'
        ORDER BY s.student_number, a.attempt_number
        LIMIT 20000
      `, [examinationId]);
      const published = publication.rows?.[0] ?? null;
      return {
        examination: { id: current.id, title: current.title, status: current.status },
        readiness: {
          inProgress: Number(state.in_progress ?? 0),
          awaitingGrading: Number(state.awaiting_grading ?? 0),
          graded: Number(state.graded ?? 0)
        },
        publication: published ? {
          isPublished: true, publishedAt: published.published_at, publishedBy: published.published_by
        } : { isPublished: false, publishedAt: null, publishedBy: null },
        results: (rows.rows ?? []).map(row => ({ ...row, score: Number(row.score) }))
      };
    },

    async publishResults({ examinationId, publishedBy }) {
      if (typeof examinationId !== "string" || !/^[0-9a-f-]{36}$/i.test(examinationId) ||
          typeof publishedBy !== "string" || !/^[0-9a-f-]{36}$/i.test(publishedBy)) {
        throw fail("INVALID_RESULT_PUBLICATION");
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(`
          SELECT id, status, closes_at,
            (closes_at IS NOT NULL AND closes_at <= now()) AS closed_by_time
          FROM examinations WHERE id = $1 FOR UPDATE
        `, [examinationId]);
        const exam = locked.rows?.[0];
        if (!exam) throw fail("EXAM_NOT_FOUND");
        if (![ "CLOSED", "ARCHIVED" ].includes(exam.status) && exam.closed_by_time !== true) {
          throw fail("EXAM_NOT_CLOSED");
        }
        const readiness = await client.query(`
          SELECT COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::integer AS in_progress,
            COUNT(*) FILTER (WHERE status IN ('SUBMITTED','AUTO_SUBMITTED'))::integer AS awaiting_grading,
            COUNT(*) FILTER (WHERE status = 'GRADED')::integer AS graded
          FROM exam_attempts WHERE examination_id = $1 AND status <> 'VOIDED'
        `, [examinationId]);
        const state = readiness.rows?.[0] ?? {};
        if (Number(state.in_progress ?? 0) > 0) throw fail("EXAM_ATTEMPTS_IN_PROGRESS");
        if (Number(state.awaiting_grading ?? 0) > 0) throw fail("RESULTS_NOT_READY");
        if (Number(state.graded ?? 0) === 0) throw fail("RESULTS_EMPTY");

        const existing = await client.query(`
          SELECT id, published_at, published_by FROM result_publications
          WHERE examination_id = $1 AND is_active = true
          ORDER BY published_at DESC LIMIT 1 FOR UPDATE
        `, [examinationId]);
        if (existing.rows?.length) {
          const row = existing.rows[0];
          await client.query("COMMIT");
          return { id: row.id, examinationId, publishedAt: row.published_at, publishedBy: row.published_by, alreadyPublished: true };
        }
        const inserted = await client.query(`
          INSERT INTO result_publications (examination_id, published_by, is_active)
          VALUES ($1,$2,true)
          RETURNING id, examination_id, published_at, published_by
        `, [examinationId, publishedBy]);
        const publication = inserted.rows[0];
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id, metadata)
          VALUES ($1, 'EXAMINATION_RESULTS_PUBLISHED', 'EXAMINATION', $2,
            jsonb_build_object('graded_attempts', $3::integer))
        `, [publishedBy, examinationId, Number(state.graded)]);
        await client.query("COMMIT");
        return { id: publication.id, examinationId: publication.examination_id,
          publishedAt: publication.published_at, publishedBy: publication.published_by,
          alreadyPublished: false };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },

    async listPublishedResultsForStudent({ studentId }) {
      if (typeof studentId !== "string" || !/^[0-9a-f-]{36}$/i.test(studentId)) {
        throw fail("INVALID_STUDENT_ID");
      }
      const result = await pool.query(`
        SELECT a.id AS attempt_id, a.attempt_number, a.score, a.grade,
          a.submitted_at, a.graded_at, e.id AS examination_id,
          e.title AS examination_title, c.code AS course_code,
          c.name_en AS course_name, ay.label AS academic_year,
          sem.name AS semester_name, publication.published_at
        FROM exam_attempts a
        JOIN result_publications publication
          ON publication.examination_id = a.examination_id AND publication.is_active = true
        JOIN examinations e ON e.id = a.examination_id
        JOIN course_offerings offering ON offering.id = e.course_offering_id
        JOIN courses c ON c.id = offering.course_id
        JOIN semesters sem ON sem.id = offering.semester_id
        JOIN academic_years ay ON ay.id = sem.academic_year_id
        WHERE a.student_id = $1 AND a.status = 'GRADED'
        ORDER BY publication.published_at DESC, e.title, a.attempt_number
        LIMIT 500
      `, [studentId]);
      return (result.rows ?? []).map(row => ({
        attemptId: row.attempt_id, attemptNumber: row.attempt_number,
        score: Number(row.score), grade: row.grade, submittedAt: row.submitted_at,
        gradedAt: row.graded_at, examinationId: row.examination_id,
        examinationTitle: row.examination_title, courseCode: row.course_code,
        courseName: row.course_name, academicYear: row.academic_year,
        semesterName: row.semester_name, publishedAt: row.published_at
      }));
    }
  };
}
