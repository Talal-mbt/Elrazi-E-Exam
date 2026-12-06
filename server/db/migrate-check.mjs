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
  assert.equal(result.count, 23);
  assert.equal(fake.applied.size, 23);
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

test("migration runner switches to a validated non-login schema owner before DDL", async () => {
  const fake = fakePool();
  await applyMigrations({
    pool: fake.pool,
    ownerRole: "elrazi_schema_owner",
    loadMigration: async () => "BEGIN; COMMIT;"
  });
  const roleIndex = fake.calls.findIndex((call) => call.sql === 'SET ROLE "elrazi_schema_owner"');
  const lockIndex = fake.calls.findIndex((call) => call.sql.includes("pg_advisory_lock"));
  assert.ok(roleIndex >= 0 && roleIndex < lockIndex);
});

test("migration runner rejects unsafe schema owner identifiers", async () => {
  const fake = fakePool();
  await assert.rejects(
    applyMigrations({ pool: fake.pool, ownerRole: 'owner"; DROP ROLE postgres;--', loadMigration: async () => "" }),
    /safe PostgreSQL role identifier/
  );
});


test("exam close and result publication permissions migration is registered last", () => {
  assert.deepEqual(MIGRATIONS.at(-1), [
    "023-exam-close-and-result-publication-permissions",
    "../../docs/architecture/023-exam-close-and-result-publication-permissions.sql"
  ]);
});
