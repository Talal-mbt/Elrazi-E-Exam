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
