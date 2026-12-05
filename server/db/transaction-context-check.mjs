import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseContext } from "./transaction-context.mjs";

function fakePool() {
  const log = [];
  const client = {
    async query(sql, values) { log.push({ sql: String(sql), values }); return { rows: [] }; },
    release() { log.push({ sql: "RELEASE_CONNECTION" }); }
  };
  return { log, pool: { async connect() { log.push({ sql: "CONNECT" }); return client; }, async query(sql, values) { log.push({ sql: String(sql), values }); return { rows: [] }; } } };
}

const student = { type: "STUDENT", studentId: "00000000-0000-4000-8000-000000000001" };
const staff = { type: "STAFF", staffId: "00000000-0000-4000-8000-000000000002", assignments: [
  { collegeId: "00000000-0000-4000-8000-000000000003", departmentId: "00000000-0000-4000-8000-000000000004" }
] };

test("sets transaction-local trusted student identity and routes repository queries on the same connection", async () => {
  const { pool, log } = fakePool();
  const context = createDatabaseContext(pool);
  await context.run(student, async () => context.pool.query("SELECT protected_data"));
  assert.match(log.find((entry) => entry.sql.includes("set_config"))?.sql ?? "", /app.actor_type/);
  assert.ok(log.some((entry) => entry.sql === "SELECT protected_data"));
  assert.equal(log.at(-2).sql, "COMMIT");
  assert.equal(log.at(-1).sql, "RELEASE_CONNECTION");
});

test("sets only verified staff assignment scope in transaction-local settings", async () => {
  const { pool, log } = fakePool();
  const context = createDatabaseContext(pool);
  await context.run(staff, async () => context.pool.query("SELECT staff_data"));
  const setting = log.find((entry) => entry.sql.includes("set_config"));
  assert.deepEqual(setting.values, ["STAFF", staff.staffId, JSON.stringify([staff.assignments[0].collegeId]), JSON.stringify([staff.assignments[0].departmentId]), "false"]);
});

test("nested repository transactions use savepoints and cannot commit the request transaction", async () => {
  const { pool, log } = fakePool();
  const context = createDatabaseContext(pool);
  await context.run(student, async () => {
    const client = await context.pool.connect();
    await client.query("BEGIN");
    await client.query("UPDATE protected_data SET value = $1", [1]);
    await client.query("COMMIT");
    client.release();
  });
  assert.ok(log.some((entry) => /^SAVEPOINT elrazi_nested_/.test(entry.sql)));
  assert.ok(log.some((entry) => /^RELEASE SAVEPOINT elrazi_nested_/.test(entry.sql)));
  assert.equal(log.filter((entry) => entry.sql === "COMMIT").length, 1);
});

test("rolls back request transaction on failure and does not leak context to later queries", async () => {
  const { pool, log } = fakePool();
  const context = createDatabaseContext(pool);
  await assert.rejects(() => context.run(student, async () => { throw new Error("fail"); }), /fail/);
  await context.pool.query("SELECT outside");
  assert.ok(log.some((entry) => entry.sql === "ROLLBACK"));
  assert.equal(log.at(-1).sql, "SELECT outside");
});

test("rejects malformed principal identifiers before exposing transaction context", async () => {
  const { pool, log } = fakePool();
  const context = createDatabaseContext(pool);
  await assert.rejects(() => context.run({ type: "STUDENT", studentId: "not-a-uuid" }, async () => {}), { code: "INVALID_AUTHENTICATED_PRINCIPAL" });
  assert.ok(log.some((entry) => entry.sql === "ROLLBACK"));
});
