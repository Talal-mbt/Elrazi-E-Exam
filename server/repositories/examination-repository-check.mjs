import test from "node:test";
import assert from "node:assert/strict";
import { createExaminationRepository } from "./examination-repository.mjs";

function fakePool({ status = "OPEN", active = 0 } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const text = String(sql);
      calls.push({ sql: text, params });
      if (text.includes("SELECT id, status FROM examinations")) return { rows: [{ id: "00000000-0000-0000-0000-000000000001", status }] };
      if (text.includes("SELECT COUNT(*)::integer AS total FROM exam_attempts")) return { rows: [{ total: active }] };
      if (text.includes("UPDATE examinations SET status")) return { rows: [{ id: "00000000-0000-0000-0000-000000000001", status: "CLOSED" }] };
      return { rows: [] };
    },
    release() {}
  };
  return { calls, pool: { query: client.query.bind(client), connect: async () => client } };
}

test("closes an open examination transactionally and audits the actor", async () => {
  const fake = fakePool();
  const repo = createExaminationRepository(fake.pool);
  const result = await repo.close({ examinationId: "00000000-0000-0000-0000-000000000001", staffId: "staff-1" });
  assert.equal(result.status, "CLOSED");
  assert.ok(fake.calls.some(call => call.sql === "BEGIN"));
  assert.ok(fake.calls.some(call => call.sql.includes("EXAMINATION_CLOSED")));
  assert.ok(fake.calls.some(call => call.sql === "COMMIT"));
});

test("refuses to close while a student attempt is still in progress", async () => {
  const fake = fakePool({ active: 1 });
  const repo = createExaminationRepository(fake.pool);
  await assert.rejects(repo.close({ examinationId: "00000000-0000-0000-0000-000000000001", staffId: "staff-1" }), { code: "EXAM_ATTEMPTS_IN_PROGRESS" });
  assert.ok(fake.calls.some(call => call.sql === "ROLLBACK"));
});

test("refuses to close a draft examination", async () => {
  const repo = createExaminationRepository(fakePool({ status: "DRAFT" }).pool);
  await assert.rejects(repo.close({ examinationId: "00000000-0000-0000-0000-000000000001", staffId: "staff-1" }), { code: "EXAM_NOT_CLOSABLE" });
});
