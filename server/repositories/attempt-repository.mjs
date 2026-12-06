import { createHash, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Server-authoritative examination attempt lifecycle.
 * The private question_snapshot contains answer keys and must never be returned to students.
 */
export function createAttemptRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  }

  const fail = (code) => Object.assign(new Error(code), { code });

  return {
    async startAttempt({ studentId, examinationId, now = new Date() }) {
      if (!studentId || !examinationId) throw new TypeError("studentId and examinationId are required.");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Serialize only competing starts for this same student/exam pair.
        // Avoid a global examination lock that would bottleneck all candidates.
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || $2::text, 0))",
          [studentId, examinationId]
        );
        const examResult = await client.query(`
          SELECT id, course_offering_id, title, question_count, duration_seconds,
                 opens_at, closes_at, max_attempts, status, selection_mode,
                 question_order_randomized, option_order_randomized
          FROM examinations WHERE id = $1 FOR SHARE
        `, [examinationId]);
        const exam = examResult.rows?.[0];
        if (!exam) throw fail("EXAM_NOT_FOUND");
        const instant = new Date(now);
        if (exam.status !== "OPEN" && exam.status !== "SCHEDULED") throw fail("EXAM_NOT_OPEN");
        if (exam.opens_at && instant < new Date(exam.opens_at)) throw fail("EXAM_NOT_OPEN");
        if (exam.closes_at && instant >= new Date(exam.closes_at)) throw fail("EXAM_CLOSED");

        const eligibility = await client.query(`
          SELECT s.id
          FROM students s
          JOIN student_identity_profiles sip ON sip.student_id = s.id
          JOIN course_registrations cr ON cr.student_id = s.id
          JOIN examinations e ON e.course_offering_id = cr.course_offering_id
          WHERE s.id = $1 AND e.id = $2
            AND s.academic_status = 'ACTIVE'
            AND sip.identity_verified_at IS NOT NULL
            AND cr.status = 'REGISTERED'
          LIMIT 1
        `, [studentId, examinationId]);
        if (!eligibility.rows?.length) throw fail("STUDENT_NOT_ELIGIBLE");

        // Resume the candidate's active attempt after refresh, tab closure or network loss.
        // The advisory lock above serializes this lookup with any competing start request.
        const activeResult = await client.query(`
          SELECT id, attempt_number, started_at, deadline_at, status, question_snapshot
          FROM exam_attempts
          WHERE student_id = $1 AND examination_id = $2 AND status = 'IN_PROGRESS'
          ORDER BY attempt_number DESC
          LIMIT 1
          FOR UPDATE
        `, [studentId, examinationId]);
        const activeAttempt = activeResult.rows?.[0];
        if (activeAttempt) {
          if (instant >= new Date(activeAttempt.deadline_at)) throw fail("ATTEMPT_DEADLINE_PASSED");
          const safeQuestions = (activeAttempt.question_snapshot ?? []).map(
            ({ correctOptionKey, explanation, ...safe }) => safe
          );
          const savedAnswers = await client.query(
            "SELECT question_id, selected_option_key, is_flagged, saved_at FROM exam_answers WHERE attempt_id = $1",
            [activeAttempt.id]
          );
          await client.query("COMMIT");
          return {
            id: activeAttempt.id,
            attempt_number: activeAttempt.attempt_number,
            started_at: activeAttempt.started_at,
            deadline_at: activeAttempt.deadline_at,
            server_now: instant.toISOString(),
            status: activeAttempt.status,
            examinationId,
            title: exam.title,
            resumed: true,
            questions: safeQuestions,
            savedAnswers: (savedAnswers.rows ?? []).map((row) => ({ question_id: row.question_id, selected_option_key: row.selected_option_key, is_flagged: row.is_flagged, saved_at: row.saved_at }))
          };
        }

        const countResult = await client.query(`
          SELECT COUNT(*)::integer AS used
          FROM exam_attempts
          WHERE student_id = $1 AND examination_id = $2 AND status <> 'VOIDED'
        `, [studentId, examinationId]);
        const used = countResult.rows[0].used;
        if (used >= exam.max_attempts) throw fail("ATTEMPTS_EXHAUSTED");

        const questionsResult = await client.query(`
          WITH selected AS (
            SELECT q.id, q.question_text, q.options, q.correct_option_key, q.explanation, eq.position
            FROM examination_question_sets eq
            JOIN question_bank_questions q ON q.id = eq.question_id
            WHERE eq.examination_id = $1 AND q.status = 'APPROVED'
            ORDER BY CASE WHEN $3::boolean THEN random() ELSE COALESCE(eq.position, 2147483647) END, q.id
            LIMIT $2
          )
          SELECT id, question_text, options, correct_option_key, explanation
          FROM selected
          ORDER BY CASE WHEN $4::boolean THEN random() ELSE COALESCE(position, 2147483647) END, id
`, [examinationId, exam.question_count, exam.selection_mode === 'RANDOM', exam.question_order_randomized]);
        if (questionsResult.rows?.length !== exam.question_count) throw fail("QUESTION_SET_INCOMPLETE");

        const snapshot = questionsResult.rows.map((q, index) => {
          if (!Array.isArray(q.options) || q.options.length < 4 || q.options.length > 5) {
            throw fail("QUESTION_SET_INVALID");
          }
          const options = q.options.map((option) => ({
            key: String(option.key ?? option.id ?? ""),
            text: String(option.text ?? option.label ?? "")
          }));
          const keys = options.map((option) => option.key);
          if (options.some((option) => !option.key || !option.text) ||
              new Set(keys).size !== keys.length || !keys.includes(q.correct_option_key)) {
            throw fail("QUESTION_SET_INVALID");
          }
          if (exam.option_order_randomized) {
            for (let i = options.length - 1; i > 0; i--) {
              const j = randomInt(i + 1);
              [options[i], options[j]] = [options[j], options[i]];
            }
          }
          return {
            id: q.id,
            position: index + 1,
            stem: q.question_text,
            options,
            correctOptionKey: q.correct_option_key,
            explanation: q.explanation ?? null
          };
        });
        const inserted = await client.query(`
          INSERT INTO exam_attempts
            (examination_id, student_id, attempt_number, status, started_at,
             deadline_at, question_snapshot)
          VALUES ($1, $2, $3, 'IN_PROGRESS', $4,
                  LEAST($4::timestamptz + ($5 * interval '1 second'), COALESCE($6, $4::timestamptz + ($5 * interval '1 second'))),
                  $7::jsonb)
          RETURNING id, attempt_number, started_at, deadline_at, status
        `, [examinationId, studentId, used + 1, instant.toISOString(),
             exam.duration_seconds, exam.closes_at, JSON.stringify(snapshot)]);
        const attempt = inserted.rows[0];
        await client.query(`
          INSERT INTO exam_attempt_events (attempt_id, event_type)
          VALUES ($1, 'STARTED')
        `, [attempt.id]);
        await client.query("COMMIT");
        return {
          ...attempt,
          examinationId,
          title: exam.title,
          server_now: instant.toISOString(),
          questions: snapshot.map(({ correctOptionKey, explanation, ...safe }) => safe),
          savedAnswers: []
        };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async saveAnswer({ attemptId, studentId, questionId, selectedOptionKey, flagged = false, clientEventId, now = new Date() }) {
      if (!attemptId || !studentId || !questionId || (selectedOptionKey != null && typeof selectedOptionKey !== "string")) {
        throw new TypeError("attemptId, studentId, questionId and selectedOptionKey are required.");
      }
      if (typeof clientEventId !== "string" || clientEventId.length < 16 || clientEventId.length > 128) {
        throw new TypeError("A valid idempotency key is required.");
      }
      const instant = new Date(now);
      const requestHash = createHash("sha256")
        .update(JSON.stringify({ attemptId, questionId, selectedOptionKey, flagged: Boolean(flagged) }))
        .digest();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`
          DELETE FROM api_idempotency_records
          WHERE principal_type = 'STUDENT' AND principal_id = $1
            AND route_key = 'attempt.answer' AND idempotency_key = $2
            AND expires_at <= $3
        `, [studentId, clientEventId, instant.toISOString()]);
        const reservation = await client.query(`
          INSERT INTO api_idempotency_records
            (principal_type, principal_id, route_key, idempotency_key, request_hash, expires_at)
          VALUES ('STUDENT', $1, 'attempt.answer', $2, $3, $4::timestamptz + interval '24 hours')
          ON CONFLICT (principal_type, principal_id, route_key, idempotency_key) DO NOTHING
          RETURNING id
        `, [studentId, clientEventId, requestHash, instant.toISOString()]);

        if (!reservation.rows?.length) {
          const prior = await client.query(`
            SELECT request_hash, response_body
            FROM api_idempotency_records
            WHERE principal_type = 'STUDENT' AND principal_id = $1
              AND route_key = 'attempt.answer' AND idempotency_key = $2
            FOR UPDATE
          `, [studentId, clientEventId]);
          const previousHash = prior.rows?.[0]?.request_hash;
          if (!previousHash || previousHash.length !== requestHash.length ||
              !timingSafeEqual(previousHash, requestHash)) {
            throw fail("IDEMPOTENCY_KEY_REUSED");
          }
          if (prior.rows[0].response_body) {
            await client.query("COMMIT");
            return prior.rows[0].response_body;
          }
          throw fail("IDEMPOTENCY_REQUEST_IN_PROGRESS");
        }

        const result = await client.query(`
          WITH owned AS (
            SELECT id, question_snapshot
            FROM exam_attempts
            WHERE id = $1 AND student_id = $2 AND status = 'IN_PROGRESS'
              AND deadline_at > $6::timestamptz
          ), valid_question AS (
            SELECT o.id
            FROM owned o
            WHERE EXISTS (
              SELECT 1 FROM jsonb_array_elements(o.question_snapshot) q
              WHERE q->>'id' = $3
                AND ($4::text IS NULL OR EXISTS (
                  SELECT 1 FROM jsonb_array_elements(q->'options') opt
                  WHERE COALESCE(opt->>'key', opt->>'id') = $4
                ))
            )
          )
          INSERT INTO exam_answers (attempt_id, question_id, selected_option_key, is_flagged, saved_at)
          SELECT $1, $3::uuid, $4, $5, $6 FROM valid_question
          ON CONFLICT (attempt_id, question_id)
          DO UPDATE SET selected_option_key = EXCLUDED.selected_option_key,
                        is_flagged = EXCLUDED.is_flagged, saved_at = EXCLUDED.saved_at
          RETURNING attempt_id, question_id, selected_option_key, is_flagged, saved_at
        `, [attemptId, studentId, questionId, selectedOptionKey, Boolean(flagged), instant.toISOString()]);
        if (!result.rows?.length) throw fail("ANSWER_NOT_ACCEPTED");
        const saved = result.rows[0];
        await client.query(`
          INSERT INTO exam_attempt_events (attempt_id, event_type, client_event_id, metadata)
          VALUES ($1, $3, $2, jsonb_build_object('question_id', $4::text, 'flagged', $5::boolean))
          ON CONFLICT (attempt_id, client_event_id) DO NOTHING
        `, [attemptId, clientEventId, flagged ? "FLAG_CHANGED" : "ANSWER_SAVED", questionId, Boolean(flagged)]);
        await client.query(`
          UPDATE api_idempotency_records
          SET response_status = 200, response_body = $2::jsonb
          WHERE principal_type = 'STUDENT' AND principal_id = $1
            AND route_key = 'attempt.answer' AND idempotency_key = $3
        `, [studentId, JSON.stringify(saved), clientEventId]);
        await client.query("COMMIT");
        return saved;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async submitAttempt({ attemptId, studentId, now = new Date(), automatic = false }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(`
          SELECT id, status, deadline_at, submitted_at, question_snapshot
          FROM exam_attempts WHERE id = $1 AND student_id = $2 FOR UPDATE
        `, [attemptId, studentId]);
        const attempt = locked.rows?.[0];
        if (!attempt) throw fail("ATTEMPT_NOT_FOUND");
        if (attempt.status !== "IN_PROGRESS") {
          if (["SUBMITTED", "AUTO_SUBMITTED", "GRADED"].includes(attempt.status)) {
            await client.query("COMMIT");
            return {
              attemptId,
              status: attempt.status,
              submittedAt: attempt.submitted_at,
              alreadySubmitted: true
            };
          }
          throw fail("ATTEMPT_ALREADY_CLOSED");
        }
        const instant = new Date(now);
        if (!automatic && instant >= new Date(attempt.deadline_at)) throw fail("ATTEMPT_DEADLINE_PASSED");
        const answersResult = await client.query(
          "SELECT question_id, selected_option_key FROM exam_answers WHERE attempt_id = $1",
          [attemptId]
        );
        const submittedAnswers = Object.fromEntries(
          answersResult.rows.map((answer) => [answer.question_id, answer.selected_option_key])
        );
        const status = automatic ? "AUTO_SUBMITTED" : "SUBMITTED";
        await client.query(`
          UPDATE exam_attempts SET status = $2, submitted_at = $3
          WHERE id = $1
        `, [attemptId, status, instant.toISOString()]);
        await client.query(`
          INSERT INTO exam_attempt_events (attempt_id, event_type)
          VALUES ($1, $2)
        `, [attemptId, automatic ? "AUTO_SUBMITTED" : "SUBMITTED"]);
        await client.query("COMMIT");
        return { attemptId, status, submittedAt: instant.toISOString(), submittedAnswers,
          questionSnapshot: attempt.question_snapshot };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async autoSubmitExpiredAttempts({ now = new Date(), batchSize = 100 } = {}) {
      if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) throw new RangeError("batchSize must be between 1 and 1000.");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const expired = await client.query(`
          WITH due AS (
            SELECT id FROM exam_attempts
            WHERE status = 'IN_PROGRESS' AND deadline_at <= $1::timestamptz
            ORDER BY deadline_at
            FOR UPDATE SKIP LOCKED
            LIMIT $2
          )
          UPDATE exam_attempts a
          SET status = 'AUTO_SUBMITTED', submitted_at = $1::timestamptz
          FROM due
          WHERE a.id = due.id
          RETURNING a.id
        `, [new Date(now).toISOString(), batchSize]);
        for (const row of expired.rows ?? []) {
          await client.query(`
            INSERT INTO exam_attempt_events (attempt_id, event_type)
            VALUES ($1, 'AUTO_SUBMITTED')
          `, [row.id]);
        }
        // Include earlier submissions whose grading failed during a previous worker pass.
        const pending = await client.query(`
          SELECT id FROM exam_attempts
          WHERE status IN ('SUBMITTED', 'AUTO_SUBMITTED')
          ORDER BY submitted_at
          FOR UPDATE SKIP LOCKED
          LIMIT $1
        `, [batchSize]);
        await client.query("COMMIT");
        return (pending.rows ?? []).map(row => row.id);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },

    async listPendingForExamination({ examinationId, limit = 250 }) {
      if (typeof examinationId !== "string" || !/^[0-9a-f-]{36}$/i.test(examinationId) ||
          !Number.isInteger(limit) || limit < 1 || limit > 500) {
        throw new TypeError("Invalid pending grading query.");
      }
      const result = await pool.query(`
        SELECT id FROM exam_attempts
        WHERE examination_id = $1 AND status IN ('SUBMITTED','AUTO_SUBMITTED')
        ORDER BY submitted_at ASC, id ASC
        LIMIT $2
      `, [examinationId, limit]);
      const remaining = await pool.query(`
        SELECT COUNT(*)::integer AS total FROM exam_attempts
        WHERE examination_id = $1 AND status IN ('SUBMITTED','AUTO_SUBMITTED')
      `, [examinationId]);
      return { attemptIds: (result.rows ?? []).map(row => row.id), remaining: Number(remaining.rows?.[0]?.total ?? 0) };
    },

    async gradeSubmittedAttempt({ attemptId, gradedBy = null }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(`
          SELECT id, status, question_snapshot FROM exam_attempts
          WHERE id = $1 FOR UPDATE
        `, [attemptId]);
        const attempt = locked.rows?.[0];
        if (!attempt) throw fail("ATTEMPT_NOT_FOUND");
        if (!["SUBMITTED", "AUTO_SUBMITTED"].includes(attempt.status)) throw fail("ATTEMPT_NOT_READY_FOR_GRADING");
        const answers = await client.query(
          "SELECT question_id, selected_option_key FROM exam_answers WHERE attempt_id = $1",
          [attemptId]
        );
        const answerMap = Object.fromEntries(answers.rows.map(x => [x.question_id, x.selected_option_key]));
        let correct = 0;
        for (const q of attempt.question_snapshot) if (answerMap[q.id] === q.correctOptionKey) correct++;
        const score = correct * 0.5;
        const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 50 ? "D" : "F";
        const updated = await client.query(`
          UPDATE exam_attempts
          SET status = 'GRADED', score = $2, grade = $3, graded_at = now()
          WHERE id = $1
          RETURNING id, score, grade, graded_at, status
        `, [attemptId, score, grade]);
        await client.query(`
          INSERT INTO exam_attempt_events (attempt_id, event_type, metadata)
          VALUES ($1, 'GRADED', jsonb_build_object('grading', 'completed', 'graded_by', $2::text))
        `, [attemptId, gradedBy]);
        await client.query("COMMIT");
        return { ...updated.rows[0], correctAnswers: correct, questionCount: attempt.question_snapshot.length };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}

function failForAnswer(code) { return Object.assign(new Error(code), { code }); }
