import test from "node:test";
import assert from "node:assert/strict";
import { createQuestionRepository } from "./question-repository.mjs";

test("question bank repository lists only the requested course with bounded pagination", async () => {
  let received;
  const pool = {
    async query(sql, params) {
      received = { sql, params };
      return { rows: [{ id: "q1", course_id: "course-1", question_text: "Question text", total_count: 1 }] };
    },
    async connect() { throw new Error("not used"); }
  };
  const repository = createQuestionRepository(pool);
  const result = await repository.listForCourse({ courseId: "course-1", limit: 25, offset: 50 });
  assert.match(received.sql, /WHERE course_id = \$1/);
  assert.deepEqual(received.params, ["course-1", 25, 50]);
  assert.equal(result.total, 1);
  assert.equal(result.items[0].id, "q1");
  assert.equal("total_count" in result.items[0], false);
});
