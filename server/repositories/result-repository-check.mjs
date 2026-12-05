import test from "node:test";
import assert from "node:assert/strict";
import { createResultRepository } from "./result-repository.mjs";

function fakePool({ examExists = true, closed = true, inProgress = 0, awaiting = 0, graded = 2 } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM examinations")) return { rows: examExists ? [{ id: "e-1", title: "Final", status: closed ? "CLOSED" : "OPEN", closed_by_time: closed }] : [] };
      if (sql.includes("COUNT(*) FILTER")) return { rows: [{ in_progress: inProgress, awaiting_grading: awaiting, graded }] };
      if (sql.includes("FROM exam_attempts a")) return { rows: [{ attempt_id: "a-1", student_number: "DEMO-1", grade: "A" }] };
      return { rows: [] };
    },
    async connect() { return { query: async () => ({ rows: [] }), release() {} }; }
  };
}

test("administrative result list is available after closure and grading", async () => {
  const pool = fakePool();
  const repository = createResultRepository(pool);
  const result = await repository.listResultsForAdmin({ examinationId: "e-1" });
  assert.equal(result.examination.title, "Final");
  assert.equal(result.readiness.graded, 2);
  assert.equal(result.results[0].grade, "A");
  assert.ok(pool.calls.some(call => call.sql.includes("status = 'GRADED'")));
});

test("administrative result list is blocked before exam closure", async () => {
  const repository = createResultRepository(fakePool({ closed: false }));
  await assert.rejects(repository.listResultsForAdmin({ examinationId: "e-1" }), { code: "EXAM_NOT_CLOSED" });
});

test("administrative result list is blocked while attempts remain active or ungraded", async () => {
  for (const state of [{ inProgress: 1, awaiting: 0 }, { inProgress: 0, awaiting: 1 }]) {
    const repository = createResultRepository(fakePool(state));
    await assert.rejects(repository.listResultsForAdmin({ examinationId: "e-1" }), { code: "RESULTS_NOT_READY" });
  }
});

test("administrative result list rejects unknown exams", async () => {
  const repository = createResultRepository(fakePool({ examExists: false }));
  await assert.rejects(repository.listResultsForAdmin({ examinationId: "missing" }), { code: "EXAM_NOT_FOUND" });
});
