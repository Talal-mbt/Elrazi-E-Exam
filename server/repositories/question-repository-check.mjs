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

const validDraft = {
  questionText: "Which clinical finding is most appropriate?",
  options: [{ key: "A", text: "First answer" }, { key: "B", text: "Second answer" }, { key: "C", text: "Third answer" }, { key: "D", text: "Fourth answer" }],
  correctOptionKey: "A",
  explanation: "A short clinical explanation.",
  sourceReference: "Approved textbook, 12th edition"
};

test("question draft update records an immutable version after ownership and state checks", async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT id, course_id, created_by, status")) return { rows: [{ id: "q1", course_id: "c1", created_by: "staff-1", status: "DRAFT" }] };
      if (String(sql).includes("SELECT id FROM question_bank_questions WHERE content_hash")) return { rows: [] };
      if (String(sql).includes("UPDATE question_bank_questions")) return { rows: [{ id: "q1", course_id: "c1", status: "DRAFT" }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  const pool = { query: async () => ({ rows: [] }), connect: async () => client };
  const repository = createQuestionRepository(pool);
  const result = await repository.updateDraft({ questionId: "q1", staffId: "staff-1", draft: validDraft, reason: "Corrected source" });
  assert.equal(result.id, "q1");
  assert.ok(calls.some((call) => call.sql.includes("question_bank_question_versions") && call.sql.includes("'UPDATED'")));
  assert.equal(calls.at(-2).sql, "COMMIT");
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("question draft update rejects an author mismatch or non-draft state", async () => {
  const client = {
    async query(sql) {
      if (String(sql).includes("SELECT id, course_id, created_by, status")) return { rows: [{ id: "q1", course_id: "c1", created_by: "other-staff", status: "APPROVED" }] };
      return { rows: [] };
    },
    release() {}
  };
  const repository = createQuestionRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  await assert.rejects(() => repository.updateDraft({ questionId: "q1", staffId: "staff-1", draft: validDraft }), { code: "QUESTION_NOT_EDITABLE" });
});

test("question retirement records a version and audit event", async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(String(sql));
      if (String(sql).includes("SELECT id, course_id, status, question_text")) return { rows: [{ id: "q1", course_id: "c1", status: "APPROVED", question_text: validDraft.questionText, options: validDraft.options, correct_option_key: "A", explanation: "Explain", source_reference: "Source" }] };
      if (String(sql).includes("UPDATE question_bank_questions")) return { rows: [{ id: "q1", status: "RETIRED" }] };
      return { rows: [] };
    },
    release() {}
  };
  const repository = createQuestionRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  const result = await repository.retire({ questionId: "q1", staffId: "reviewer-1", reason: "Superseded content" });
  assert.equal(result.status, "RETIRED");
  assert.ok(calls.some((sql) => sql.includes("'RETIRED'") && sql.includes("question_bank_question_versions")));
  assert.ok(calls.some((sql) => sql.includes("QUESTION_RETIRED")));
});
