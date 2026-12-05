import { createDatabasePool } from "./pool.mjs";
import { applyMigrations } from "./migrate.mjs";

const pool = createDatabasePool();
try {
  const result = await applyMigrations({ pool });
  process.stdout.write(`Database migrations complete. Applied: ${result.count}.\n`);
} catch (error) {
  process.stderr.write(`Database migration failed: ${error?.code ?? error?.message ?? "UNKNOWN_ERROR"}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
