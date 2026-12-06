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

test("administrative result list exposes readiness without leaking unpublished student results", async () => {
  for (const state of [{ inProgress: 1, awaiting: 0 }, { inProgress: 0, awaiting: 1 }]) {
    const repository = createResultRepository(fakePool(state));
    const result = await repository.listResultsForAdmin({ examinationId: "e-1" });
    assert.equal(result.readiness.inProgress, state.inProgress);
    assert.equal(result.readiness.awaitingGrading, state.awaiting);
    assert.equal(result.publication.isPublished, false);
  }
});

test("administrative result list rejects unknown exams", async () => {
  const repository = createResultRepository(fakePool({ examExists: false }));
  await assert.rejects(repository.listResultsForAdmin({ examinationId: "missing" }), { code: "EXAM_NOT_FOUND" });
});

function publicationPool({ inProgress = 0, awaiting = 0, graded = 2, existing = null, closed = true } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const text = String(sql);
      calls.push({ sql: text, params });
      if (text.includes("SELECT id, status, closes_at")) return { rows: closed ? [{ id: "00000000-0000-0000-0000-000000000010", status: "CLOSED", closed_by_time: true }] : [{ id: "00000000-0000-0000-0000-000000000010", status: "OPEN", closed_by_time: false }] };
      if (text.includes("COUNT(*) FILTER")) return { rows: [{ in_progress: inProgress, awaiting_grading: awaiting, graded }] };
      if (text.includes("SELECT id, published_at, published_by")) return { rows: existing ? [existing] : [] };
      if (text.includes("INSERT INTO result_publications")) return { rows: [{ id: "publication-1", examination_id: params[0], published_at: "2026-12-06T10:00:00Z", published_by: params[1] }] };
      return { rows: [] };
    },
    release() {}
  };
  return { calls, pool: { query: client.query.bind(client), connect: async () => client } };
}

test("publishes only closed, fully graded results and records an audit event", async () => {
  const fake = publicationPool();
  const repo = createResultRepository(fake.pool);
  const result = await repo.publishResults({
    examinationId: "00000000-0000-0000-0000-000000000010",
    publishedBy: "00000000-0000-0000-0000-000000000020"
  });
  assert.equal(result.alreadyPublished, false);
  assert.equal(result.id, "publication-1");
  assert.ok(fake.calls.some(call => call.sql.includes("EXAMINATION_RESULTS_PUBLISHED")));
  assert.ok(fake.calls.some(call => call.sql === "COMMIT"));
});

test("publication refuses active or ungraded attempts and empty result sets", async () => {
  for (const state of [
    { inProgress: 1, awaiting: 0, graded: 2, error: "EXAM_ATTEMPTS_IN_PROGRESS" },
    { inProgress: 0, awaiting: 1, graded: 2, error: "RESULTS_NOT_READY" },
    { inProgress: 0, awaiting: 0, graded: 0, error: "RESULTS_EMPTY" }
  ]) {
    const repo = createResultRepository(publicationPool(state).pool);
    await assert.rejects(repo.publishResults({
      examinationId: "00000000-0000-0000-0000-000000000010",
      publishedBy: "00000000-0000-0000-0000-000000000020"
    }), { code: state.error });
  }
});

test("publication is idempotent when an active publication already exists", async () => {
  const repo = createResultRepository(publicationPool({
    existing: { id: "publication-old", published_at: "2026-12-05T10:00:00Z", published_by: "staff-1" }
  }).pool);
  const result = await repo.publishResults({
    examinationId: "00000000-0000-0000-0000-000000000010",
    publishedBy: "00000000-0000-0000-0000-000000000020"
  });
  assert.equal(result.alreadyPublished, true);
  assert.equal(result.id, "publication-old");
});

test("student result query is restricted to the authenticated student and active publications", async () => {
  let call;
  const repo = createResultRepository({
    async query(sql, params) {
      call = { sql: String(sql), params };
      return { rows: [{ attempt_id: "attempt-1", attempt_number: 1, score: "85.50", grade: "B",
        examination_id: "exam-1", examination_title: "Final", course_code: "MED301",
        course_name: "Clinical Medicine", academic_year: "2026/2027", semester_name: "Semester 1",
        published_at: "2026-12-06T10:00:00Z" }] };
    },
    async connect() { throw new Error("not used"); }
  });
  const rows = await repo.listPublishedResultsForStudent({ studentId: "00000000-0000-0000-0000-000000000020" });
  assert.deepEqual(call.params, ["00000000-0000-0000-0000-000000000020"]);
  assert.match(call.sql, /publication\.is_active = true/);
  assert.equal(rows[0].score, 85.5);
  assert.equal(rows[0].grade, "B");
});
