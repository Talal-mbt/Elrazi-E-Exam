import { createDatabasePool } from "./pool.mjs";

const pool = createDatabasePool();
try {
  for (const role of ["elrazi_api", "elrazi_maintenance"]) {
    try {
      await pool.query(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
    } catch (error) {
      if (error.code !== "42710") throw error;
    }
    await pool.query(`ALTER ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
  }
  process.stdout.write("CI-only non-login PostgreSQL roles are ready for migration grant checks.\n");
} finally {
  await pool.end();
}
