import test from "node:test";
import assert from "node:assert/strict";
import { createAttemptRepository } from "./attempt-repository.mjs";

function poolForAnswer({ replay = false, conflict = false } = {}) {
  const calls = [];
  let hash;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO api_idempotency_records")) {
        hash = params[2];
        return { rows: replay || conflict ? [] : [{ id: "idem-1" }] };
      }
      if (sql.includes("SELECT request_hash, response_body")) {
        return { rows: [{ request_hash: conflict ? Buffer.alloc(32) : hash, response_body: replay ? { attempt_id: "a", question_id: "q", selected_option_key: "C" } : null }] };
      }
      if (sql.includes("INSERT INTO exam_answers")) {
        return { rows: [{ attempt_id: "a", question_id: "q", selected_option_key: "C", is_flagged: true }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  return { calls, query: client.query.bind(client), connect: async () => client };
}

test("answer save persists selection with atomic idempotency record", async () => {
  const pool = poolForAnswer();
  const repo = createAttemptRepository(pool);
  const result = await repo.saveAnswer({
    attemptId: "a", studentId: "s", questionId: "q",
    selectedOptionKey: "C", flagged: true, clientEventId: "idempotency-key-0001"
  });
  assert.equal(result.selected_option_key, "C");
  assert.equal(result.is_flagged, true);
  assert.ok(pool.calls.some(x => x.sql.includes("UPDATE api_idempotency_records")));
  assert.ok(pool.calls.some(x => x.sql === "COMMIT"));
});

test("same idempotency key replays the stored response", async () => {
  const pool = poolForAnswer({ replay: true });
  const repo = createAttemptRepository(pool);
  const result = await repo.saveAnswer({
    attemptId: "a", studentId: "s", questionId: "q",
    selectedOptionKey: "C", clientEventId: "idempotency-key-0001"
  });
  assert.equal(result.selected_option_key, "C");
  assert.ok(pool.calls.some(x => x.sql === "COMMIT"));
  assert.equal(pool.calls.some(x => x.sql.includes("INSERT INTO exam_answers")), false);
});

test("idempotency key cannot be reused for a different payload", async () => {
  const pool = poolForAnswer({ conflict: true });
  const repo = createAttemptRepository(pool);
  await assert.rejects(() => repo.saveAnswer({
    attemptId: "a", studentId: "s", questionId: "q",
    selectedOptionKey: "C", clientEventId: "idempotency-key-0001"
  }), { code: "IDEMPOTENCY_KEY_REUSED" });
  assert.ok(pool.calls.some(x => x.sql === "ROLLBACK"));
});


test("starting again resumes the existing active attempt without exposing answer keys", async () => {
  const calls = [];
  const snapshot = [{
    id: "00000000-0000-4000-8000-000000000010",
    position: 1,
    stem: "Sample question",
    options: [{ key: "A", text: "First" }, { key: "B", text: "Second" }, { key: "C", text: "Third" }, { key: "D", text: "Fourth" }],
    correctOptionKey: "C",
    explanation: "Private explanation"
  }];
  const client = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes("SELECT id, course_offering_id, title")) {
        return { rows: [{
          id: "exam-1", title: "Test", question_count: 1, duration_seconds: 7200,
          opens_at: null, closes_at: null, max_attempts: 2, status: "OPEN",
          selection_mode: "FIXED", question_order_randomized: false, option_order_randomized: false
        }] };
      }
      if (sql.includes("SELECT s.id")) return { rows: [{ id: "student-1" }] };
      if (sql.includes("SELECT question_id, selected_option_key, is_flagged, saved_at")) return { rows: [{ question_id: snapshot[0].id, selected_option_key: "B", is_flagged: true, saved_at: "2026-12-05T10:30:00.000Z" }] };
      if (sql.includes("SELECT id, attempt_number, started_at, deadline_at, status, question_snapshot")) {
        return { rows: [{
          id: "attempt-1", attempt_number: 1, started_at: "2026-12-05T10:00:00.000Z",
          deadline_at: "2026-12-05T12:00:00.000Z", status: "IN_PROGRESS",
          question_snapshot: snapshot
        }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const pool = { query: client.query.bind(client), connect: async () => client };
  const repo = createAttemptRepository(pool);
  const result = await repo.startAttempt({
    studentId: "student-1",
    examinationId: "exam-1",
    now: new Date("2026-12-05T11:00:00.000Z")
  });
  assert.equal(result.id, "attempt-1");
  assert.equal(result.resumed, true);
  assert.equal(result.server_now, "2026-12-05T11:00:00.000Z");
  assert.equal(result.questions.length, 1);
  assert.equal(result.savedAnswers.length, 1);
  assert.equal(result.savedAnswers[0].selected_option_key, "B");
  assert.equal(result.savedAnswers[0].is_flagged, true);
  assert.equal("correctOptionKey" in result.questions[0], false);
  assert.equal("explanation" in result.questions[0], false);
  assert.equal(calls.some(sql => sql.includes("INSERT INTO exam_attempts")), false);
  assert.ok(calls.includes("COMMIT"));
});


test("repeated submission returns the original submission instead of changing state", async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes("SELECT id, status, deadline_at, submitted_at, question_snapshot")) {
        return { rows: [{
          id: "attempt-1", status: "SUBMITTED",
          deadline_at: "2026-12-05T12:00:00.000Z",
          submitted_at: "2026-12-05T11:30:00.000Z",
          question_snapshot: []
        }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const pool = { query: client.query.bind(client), connect: async () => client };
  const repo = createAttemptRepository(pool);
  const result = await repo.submitAttempt({
    attemptId: "attempt-1", studentId: "student-1",
    now: new Date("2026-12-05T11:45:00.000Z")
  });
  assert.equal(result.alreadySubmitted, true);
  assert.equal(result.status, "SUBMITTED");
  assert.equal(result.submittedAt, "2026-12-05T11:30:00.000Z");
  assert.ok(calls.includes("COMMIT"));
  assert.equal(calls.some(sql => sql.includes("UPDATE exam_attempts")), false);
});

test("flagging an unanswered question is saved without inventing an answer choice", async () => {
  const pool = poolForAnswer();
  const repo = createAttemptRepository(pool);
  await repo.saveAnswer({
    attemptId: "a", studentId: "s", questionId: "q",
    selectedOptionKey: null, flagged: true, clientEventId: "flag-only-event-0001"
  });
  const insert = pool.calls.find((call) => call.sql.includes("INSERT INTO exam_answers"));
  assert.ok(insert);
  assert.equal(insert.params[3], null);
  assert.equal(insert.params[4], true);
});

test("pending grading query is bounded and returns only submitted attempts", async () => {
  const calls = [];
  const repo = createAttemptRepository({ async query(sql, params) {
    calls.push({ sql: String(sql), params });
    if (String(sql).includes("SELECT id FROM exam_attempts")) return { rows: [{ id: "attempt-1" }, { id: "attempt-2" }] };
    return { rows: [{ total: 3 }] };
  }, async connect() { throw new Error("not used"); } });
  const result = await repo.listPendingForExamination({
    examinationId: "00000000-0000-0000-0000-000000000001", limit: 2
  });
  assert.deepEqual(result, { attemptIds: ["attempt-1", "attempt-2"], remaining: 3 });
  assert.deepEqual(calls[0].params, ["00000000-0000-0000-0000-000000000001", 2]);
  assert.match(calls[0].sql, /status IN \('SUBMITTED','AUTO_SUBMITTED'\)/);
});
