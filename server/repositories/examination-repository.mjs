import { validateExamDraft } from "../domain/exam-validation.mjs";

export function createExaminationRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required.");
  const fail = (code) => Object.assign(new Error(code), { code });
  return {
    async getOfferingScope({ courseOfferingId }) {
      const result = await pool.query(`
        SELECT co.id, d.college_id, d.id AS department_id
        FROM course_offerings co
        JOIN courses c ON c.id = co.course_id
        JOIN programmes p ON p.id = c.programme_id
        JOIN departments d ON d.id = p.department_id
        WHERE co.id = $1
      `, [courseOfferingId]);
      return result.rows?.[0] ?? null;
    },
    async getOfferingScopeForExam({ examinationId }) {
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
    async createDraft({ createdBy, draft }) {
      const checked = validateExamDraft(draft);
      if (!checked.valid) throw Object.assign(new Error("INVALID_EXAM_DRAFT"), { code: "INVALID_EXAM_DRAFT", details: checked.errors });
      const data = checked.value;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const offering = await client.query("SELECT id FROM course_offerings WHERE id = $1 FOR SHARE", [data.courseOfferingId]);
        if (!offering.rows?.length) throw fail("COURSE_OFFERING_NOT_FOUND");
        if (data.questionIds.length) {
          const questions = await client.query(`
            SELECT id FROM question_bank_questions
            WHERE id = ANY($1::uuid[]) AND status = 'APPROVED'
              AND course_id = (SELECT course_id FROM course_offerings WHERE id = $2)
          `, [data.questionIds, data.courseOfferingId]);
          if (questions.rows.length !== data.questionIds.length) throw fail("QUESTION_SET_INVALID");
        }
        const inserted = await client.query(`
          INSERT INTO examinations
            (course_offering_id, title, question_count, duration_seconds, opens_at, closes_at,
             max_attempts, selection_mode, question_order_randomized, option_order_randomized,
             status, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'DRAFT',$11)
          RETURNING id, course_offering_id, title, question_count, duration_seconds,
                    max_attempts, selection_mode, status
        `, [data.courseOfferingId, data.title, data.questionCount, data.durationSeconds,
             data.opensAt, data.closesAt, data.maxAttempts, data.selectionMode,
             data.questionOrderRandomized, data.optionOrderRandomized, createdBy]);
        const exam = inserted.rows[0];
        if (data.questionIds.length) {
          for (let i = 0; i < data.questionIds.length; i++) {
            await client.query(`
              INSERT INTO examination_question_sets (examination_id, question_id, position)
              VALUES ($1, $2, $3)
            `, [exam.id, data.questionIds[i], i + 1]);
          }
        }
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id, metadata)
          VALUES ($1, 'EXAMINATION_DRAFT_CREATED', 'EXAMINATION', $2, jsonb_build_object('question_count', 200))
        `, [createdBy, exam.id]);
        await client.query("COMMIT");
        return exam;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
    async activate({ examinationId, staffId }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const exam = await client.query("SELECT id, status, question_count FROM examinations WHERE id = $1 FOR UPDATE", [examinationId]);
        if (!exam.rows?.length) throw fail("EXAM_NOT_FOUND");
        if (exam.rows[0].status !== "DRAFT") throw fail("EXAM_NOT_DRAFT");
        const count = await client.query(`
          SELECT COUNT(*)::integer AS total
          FROM examination_question_sets eq
          JOIN question_bank_questions q ON q.id = eq.question_id AND q.status = 'APPROVED'
          WHERE eq.examination_id = $1
        `, [examinationId]);
        if (count.rows[0].total < exam.rows[0].question_count) throw fail("QUESTION_SET_INCOMPLETE");
        const updated = await client.query(`
          UPDATE examinations SET status = CASE WHEN closes_at IS NOT NULL AND closes_at <= now() THEN 'CLOSED' WHEN opens_at IS NOT NULL AND opens_at > now() THEN 'SCHEDULED' ELSE 'OPEN' END
          WHERE id = $1 RETURNING id, status
        `, [examinationId]);
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id)
          VALUES ($1, 'EXAMINATION_ACTIVATED', 'EXAMINATION', $2)
        `, [staffId, examinationId]);
        await client.query("COMMIT");
        return updated.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }
  };
}
