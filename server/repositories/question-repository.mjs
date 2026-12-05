import { validateQuestionDraft } from "../domain/question-validation.mjs";

export function createQuestionRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required.");
  const fail = (code) => Object.assign(new Error(code), { code });
  return {
    async getCourseScope({ courseId }) {
      const result = await pool.query(`
        SELECT c.id AS course_id, d.id AS department_id, d.college_id
        FROM courses c
        JOIN programmes p ON p.id = c.programme_id
        JOIN departments d ON d.id = p.department_id
        WHERE c.id = $1 AND c.is_active = true
      `, [courseId]);
      return result.rows?.[0] ?? null;
    },

    async getQuestionScope({ questionId }) {
      const result = await pool.query(`
        SELECT q.id AS question_id, d.id AS department_id, d.college_id
        FROM question_bank_questions q
        JOIN courses c ON c.id = q.course_id
        JOIN programmes p ON p.id = c.programme_id
        JOIN departments d ON d.id = p.department_id
        WHERE q.id = $1
      `, [questionId]);
      return result.rows?.[0] ?? null;
    },

    async listForCourse({ courseId, limit = 50, offset = 0 }) {
      const result = await pool.query(`
        SELECT id, course_id, question_text, options, correct_option_key,
          explanation, source_reference, status, created_at, updated_at,
          approved_by, approved_at,
          COUNT(*) OVER()::integer AS total_count
        FROM question_bank_questions
        WHERE course_id = $1
        ORDER BY created_at DESC, id
        LIMIT $2 OFFSET $3
      `, [courseId, limit, offset]);
      return {
        total: Number(result.rows?.[0]?.total_count ?? 0),
        items: (result.rows ?? []).map(({ total_count, ...item }) => item)
      };
    },

    async createDraft({ courseId, createdBy, draft }) {
      const checked = validateQuestionDraft(draft);
      if (!checked.valid) throw Object.assign(new Error("INVALID_QUESTION_DRAFT"), { code: "INVALID_QUESTION_DRAFT", details: checked.errors });
      const data = checked.value;
      const duplicate = await pool.query(
        "SELECT id, course_id FROM question_bank_questions WHERE content_hash = $1 LIMIT 5",
        [Buffer.from(data.contentHash, "hex")]
      );
      const result = await pool.query(`
        INSERT INTO question_bank_questions
          (course_id, question_text, options, correct_option_key, explanation,
           source_reference, content_hash, status, created_by)
        VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, 'DRAFT', $8)
        RETURNING id, course_id, question_text, options, source_reference, status, created_at
      `, [courseId, data.questionText, JSON.stringify(data.options), data.correctOptionKey,
          data.explanation, data.sourceReference, Buffer.from(data.contentHash, "hex"), createdBy]);
      return { question: result.rows[0], possibleDuplicates: duplicate.rows ?? [] };
    },

    async submitForReview({ questionId, staffId }) {
      const result = await pool.query(`
        UPDATE question_bank_questions
        SET status = 'IN_REVIEW', updated_at = now()
        WHERE id = $1 AND created_by = $2 AND status = 'DRAFT'
        RETURNING id, status
      `, [questionId, staffId]);
      if (!result.rows?.length) throw fail("QUESTION_NOT_SUBMITTABLE");
      return result.rows[0];
    },

    async approve({ questionId, reviewerId }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(
          "SELECT id, status, created_by FROM question_bank_questions WHERE id = $1 FOR UPDATE",
          [questionId]
        );
        const question = locked.rows?.[0];
        if (!question) throw fail("QUESTION_NOT_FOUND");
        if (question.status !== "IN_REVIEW") throw fail("QUESTION_NOT_REVIEWABLE");
        if (question.created_by === reviewerId) throw fail("SELF_APPROVAL_NOT_ALLOWED");
        const updated = await client.query(`
          UPDATE question_bank_questions
          SET status = 'APPROVED', approved_by = $2, approved_at = now(), updated_at = now()
          WHERE id = $1
          RETURNING id, status, approved_by, approved_at
        `, [questionId, reviewerId]);
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id, metadata)
          VALUES ($1, 'QUESTION_APPROVED', 'QUESTION', $2, '{}'::jsonb)
        `, [reviewerId, questionId]);
        await client.query("COMMIT");
        return updated.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }
  };
}
