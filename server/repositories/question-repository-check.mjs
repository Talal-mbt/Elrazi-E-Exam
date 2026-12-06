import test from "node:test";
import assert from "node:assert/strict";
import { createQuestionRepository } from "./question-repository.mjs";
import { validateQuestionDraft } from "../domain/question-validation.mjs";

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

test("bulk question import validates rows and commits drafts with provenance atomically", async () => {
  const calls = [];
  let insertedQuestions = 0;
  const client = {
    async query(sql, params = []) {
      const text = String(sql);
      calls.push({ sql: text, params });
      if (text.includes("SELECT id FROM courses")) return { rows: [{ id: params[0] }] };
      if (text.includes("SELECT id, content_hash")) return { rows: [] };
      if (text.includes("INSERT INTO question_import_batches")) return { rows: [{
        id: "00000000-0000-0000-0000-000000000030", course_id: params[0],
        source_filename: params[1], total_rows: params[3], imported_rows: params[3]
      }] };
      if (text.includes("INSERT INTO question_bank_questions")) {
        insertedQuestions++;
        return { rows: [{ id: "00000000-0000-0000-0000-0000000000" + String(insertedQuestions).padStart(2, "0"), status: "DRAFT" }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const repository = createQuestionRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  const result = await repository.createBulkDrafts({
    courseId: "00000000-0000-0000-0000-000000000001",
    createdBy: "00000000-0000-0000-0000-000000000002",
    sourceFilename: "questions.csv",
    drafts: [
      { ...validDraft, questionText: "First valid clinical question?" },
      { ...validDraft, questionText: "Second valid clinical question?" }
    ]
  });
  assert.equal(result.totalRows, 2);
  assert.equal(result.importedRows, 2);
  assert.equal(insertedQuestions, 2);
  assert.ok(calls.some(call => call.sql.includes("question_bank_question_versions")));
  assert.ok(calls.some(call => call.sql.includes("QUESTION_BANK_BULK_IMPORTED")));
  assert.ok(calls.some(call => call.sql === "COMMIT"));
});

test("bulk question import rejects duplicates inside the file before opening a transaction", async () => {
  let connected = false;
  const repository = createQuestionRepository({
    query: async () => ({ rows: [] }),
    connect: async () => { connected = true; throw new Error("must not connect"); }
  });
  await assert.rejects(repository.createBulkDrafts({
    courseId: "00000000-0000-0000-0000-000000000001",
    createdBy: "00000000-0000-0000-0000-000000000002",
    sourceFilename: "questions.csv",
    drafts: [validDraft, validDraft]
  }), { code: "QUESTION_IMPORT_DUPLICATES" });
  assert.equal(connected, false);
});

test("bulk question import rejects invalid rows without exposing question text", async () => {
  const secret = "PRIVATE-QUESTION-STEM-TEST";
  const repository = createQuestionRepository({ query: async () => ({ rows: [] }), connect: async () => { throw new Error("must not connect"); } });
  await assert.rejects(repository.createBulkDrafts({
    courseId: "00000000-0000-0000-0000-000000000001",
    createdBy: "00000000-0000-0000-0000-000000000002",
    sourceFilename: "questions.csv",
    drafts: [{ ...validDraft, questionText: secret, options: [] }]
  }), error => error.code === "INVALID_QUESTION_IMPORT" && !JSON.stringify(error.details).includes(secret));
});

test("bulk question import rolls back when existing question hashes collide", async () => {
  const calls = [];
  const uniqueDraft = { ...validDraft, questionText: "A unique question about clinical care?" };
  const existingHash = Buffer.from(validateQuestionDraft(uniqueDraft).value.contentHash, "hex");
  const client = {
    async query(sql) {
      const text = String(sql); calls.push(text);
      if (text.includes("SELECT id FROM courses")) return { rows: [{ id: "course" }] };
      if (text.includes("SELECT id, content_hash")) return { rows: [{ id: "existing-question", content_hash: existingHash }] };
      return { rows: [] };
    },
    release() {}
  };
  const repository = createQuestionRepository({ query: async () => ({ rows: [] }), connect: async () => client });
  await assert.rejects(repository.createBulkDrafts({
    courseId: "00000000-0000-0000-0000-000000000001",
    createdBy: "00000000-0000-0000-0000-000000000002",
    sourceFilename: "questions.csv",
    drafts: [uniqueDraft]
  }), { code: "QUESTION_IMPORT_DUPLICATES" });
  assert.ok(calls.includes("ROLLBACK"));
  assert.equal(calls.some(sql => sql.includes("INSERT INTO question_bank_questions")), false);
});
