import test from "node:test";
import assert from "node:assert/strict";
import { createResultRepository } from "./result-repository.mjs";

function fakePool({ examExists = true, inProgress = 0, awaiting = 0, graded = 2 } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM examinations WHERE id")) return { rows: examExists ? [{ id: "e-1", status: "CLOSED", closes_at: "2026-01-01T00:00:00.000Z" }] : [] };
      if (sql.includes("COUNT(*) FILTER")) return { rows: [{ in_progress: inProgress, awaiting_grading: awaiting, graded }] };
      if (sql.includes("INSERT INTO result_publications")) return { rows: [{ id: "p-1", examination_id: "e-1", is_active: true }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return {
    calls,
    async query(sql, params) { calls.push({ sql, params }); return { rows: [{ score: 90, grade: "A" }] }; },
    async connect() { return client; }
  };
}

test("student result listing is restricted to active published results", async () => {
  const pool = fakePool();
  const repository = createResultRepository(pool);
  const rows = await repository.listPublishedResultsForStudent({ studentId: "s-1" });
  assert.equal(rows[0].grade, "A");
  const query = pool.calls[0].sql;
  assert.match(query, /p\.is_active = true/);
  assert.match(query, /a\.status = 'GRADED'/);
  assert.deepEqual(pool.calls[0].params, ["s-1"]);
});

test("publishes only after all non-voided attempts are graded", async () => {
  const pool = fakePool({ inProgress: 0, awaiting: 0, graded: 4 });
  const repository = createResultRepository(pool);
  const result = await repository.publishExamResults({ examinationId: "e-1", publishedBy: "staff-1" });
  assert.equal(result.is_active, true);
  assert.ok(pool.calls.some(call => call.sql === "COMMIT"));
  assert.ok(pool.calls.some(call => call.sql.includes("RESULTS_PUBLISHED")));
});

test("does not publish while an attempt is active or awaiting grading", async () => {
  for (const state of [{ inProgress: 1, awaiting: 0, graded: 2 }, { inProgress: 0, awaiting: 1, graded: 2 }]) {
    const pool = fakePool(state);
    const repository = createResultRepository(pool);
    await assert.rejects(
      repository.publishExamResults({ examinationId: "e-1", publishedBy: "staff-1" }),
      error => error.code === "RESULTS_NOT_READY"
    );
    assert.ok(pool.calls.some(call => call.sql === "ROLLBACK"));
    assert.ok(!pool.calls.some(call => call.sql.includes("INSERT INTO result_publications")));
  }
});

test("rejects unknown examination", async () => {
  const pool = fakePool({ examExists: false });
  const repository = createResultRepository(pool);
  await assert.rejects(
    repository.publishExamResults({ examinationId: "missing", publishedBy: "staff-1" }),
    error => error.code === "EXAM_NOT_FOUND"
  );
});

test("requires student identity and publisher identity", async () => {
  const repository = createResultRepository(fakePool());
  await assert.rejects(repository.listPublishedResultsForStudent({ studentId: "" }), /required/);
  await assert.rejects(repository.publishExamResults({ examinationId: "e-1", publishedBy: "" }), /required/);
});
