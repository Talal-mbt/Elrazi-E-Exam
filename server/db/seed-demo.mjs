import { readFile } from "node:fs/promises";
import { createDatabasePool } from "./pool.mjs";
import { assertDemoSeedAllowed } from "./demo-seed-guard.mjs";

const pool = createDatabasePool();
try {
  const result = await pool.query("SELECT current_database() AS database_name");
  const databaseName = result.rows?.[0]?.database_name ?? "";
  assertDemoSeedAllowed({
    environment: process.env.ELRAZI_ENV,
    confirmation: process.env.ELRAZI_DEMO_SEED_CONFIRM,
    databaseName
  });
  const sql = await readFile(new URL("./demo-seed.sql", import.meta.url), "utf8");
  await pool.query(sql);
  process.stdout.write("Fictitious academic reference data seeded into isolated demo database: " + databaseName + "\n");
} finally {
  await pool.end();
}
