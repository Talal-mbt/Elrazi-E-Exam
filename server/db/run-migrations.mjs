import { createDatabasePool } from "./pool.mjs";
import { applyMigrations } from "./migrate.mjs";

if (process.env.NODE_ENV === "production" && !process.env.MIGRATION_DATABASE_URL) {
  throw new Error("MIGRATION_DATABASE_URL is required in production; migrations must use a separate deployment credential.");
}
const pool = createDatabasePool({ env: { ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL } });
try {
  const result = await applyMigrations({ pool });
  process.stdout.write(`Database migrations complete. Applied: ${result.count}.\n`);
} catch (error) {
  process.stderr.write(`Database migration failed: ${error?.code ?? error?.message ?? "UNKNOWN_ERROR"}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
