import { readFile } from "node:fs/promises";
import { createDatabasePool } from "./pool.mjs";

if (process.env.ELRAZI_ENV !== "development" ||
    process.env.ELRAZI_DEMO_SEED_CONFIRM !== "CONFIRM_DEMO_ONLY") {
  throw new Error("Demo seed blocked. Set ELRAZI_ENV=development and ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY.");
}

const pool = createDatabasePool();
try {
  const result = await pool.query("SELECT current_database() AS database_name");
  const databaseName = result.rows?.[0]?.database_name ?? "";
  if (!/(^|[_-])demo($|[_-])/i.test(databaseName)) {
    throw new Error("Demo seed blocked: target database name must explicitly contain a demo segment.");
  }
  const sql = await readFile(new URL("./demo-seed.sql", import.meta.url), "utf8");
  await pool.query(sql);
  process.stdout.write("Fictitious academic reference data seeded into isolated demo database: " + databaseName + "\n");
} finally {
  await pool.end();
}
