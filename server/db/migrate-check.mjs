import test from "node:test";
import assert from "node:assert/strict";
import { applyMigrations, MIGRATIONS } from "./migrate.mjs";

function fakePool({ existing = [] } = {}) {
  const calls = [], applied = new Map(existing.map(([id, checksum]) => [id, checksum]));
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT checksum FROM public.schema_migrations")) {
        const value = applied.get(params[0]);
        return { rows: value ? [{ checksum: value }] : [] };
      }
      if (String(sql).includes("INSERT INTO public.schema_migrations")) {
        applied.set(params[0], params[1]); return { rows: [] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE", params: [] }); }
  };
  return { calls, applied, pool: { connect: async () => client } };
}

test("migration runner applies migrations in order and records checksums", async () => {
  const fake = fakePool();
  const loaded = [];
  const result = await applyMigrations({
    pool: fake.pool,
    loadMigration: async (path) => { loaded.push(path); return "-- " + path + "\nBEGIN;\nCOMMIT;"; }
  });
  assert.deepEqual(result.applied, MIGRATIONS.map(([id]) => id));
  assert.equal(result.count, 10);
  assert.equal(fake.applied.size, 10);
  assert.deepEqual(loaded, MIGRATIONS.map(([, path]) => path));
  assert.ok(fake.calls.some(c => c.sql.includes("pg_advisory_lock")));
});

test("migration runner skips matching checksums and blocks modified applied migrations", async () => {
  const fake = fakePool({ existing: [["001-core-schema", "old-checksum"]] });
  await assert.rejects(
    applyMigrations({ pool: fake.pool, loadMigration: async () => "-- changed migration" }),
    { code: "MIGRATION_CHECKSUM_MISMATCH", migrationId: "001-core-schema" }
  );
});
