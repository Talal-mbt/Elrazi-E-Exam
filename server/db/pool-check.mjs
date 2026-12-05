import test from "node:test";
import assert from "node:assert/strict";
import { createDatabasePool } from "./pool.mjs";

test("database pool requires a configured connection string", () => {
  assert.throws(() => createDatabasePool({ env: {} }), { code: "DATABASE_CONFIGURATION_MISSING" });
});

test("database pool defaults to verified TLS and bounded connection settings", () => {
  let options;
  class FakePool { constructor(value) { options = value; } }
  const pool = createDatabasePool({ env: { DATABASE_URL: "postgresql://not-a-real-secret", PG_POOL_MAX: "12" }, PoolClass: FakePool });
  assert.ok(pool instanceof FakePool);
  assert.equal(options.max, 12);
  assert.deepEqual(options.ssl, { rejectUnauthorized: true });
  assert.equal(options.connectionTimeoutMillis, 5000);
  assert.equal(options.statement_timeout, 15000);
});

test("database pool rejects invalid pool sizes and TLS modes", () => {
  class FakePool {}
  assert.throws(() => createDatabasePool({ env: { DATABASE_URL: "x", PG_POOL_MAX: "101" }, PoolClass: FakePool }), RangeError);
  assert.throws(() => createDatabasePool({ env: { DATABASE_URL: "x", PGSSLMODE: "insecure" }, PoolClass: FakePool }), /PGSSLMODE/);
});
