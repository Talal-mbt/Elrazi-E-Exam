import pg from "pg";

const { Pool } = pg;

/** Build a bounded PostgreSQL pool without logging connection secrets. */
export function createDatabasePool({ env = process.env, PoolClass = Pool } = {}) {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw Object.assign(new Error("DATABASE_URL is required."), { code: "DATABASE_CONFIGURATION_MISSING" });
  }
  const max = Number.parseInt(env.PG_POOL_MAX ?? "20", 10);
  if (!Number.isInteger(max) || max < 1 || max > 100) {
    throw new RangeError("PG_POOL_MAX must be between 1 and 100.");
  }
  const sslMode = env.PGSSLMODE ?? "require";
  if (!["require", "disable"].includes(sslMode)) {
    throw new Error("PGSSLMODE must be require or disable.");
  }
  return new PoolClass({
    connectionString,
    max,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 15000,
    query_timeout: 20000,
    ...(sslMode === "require" ? { ssl: { rejectUnauthorized: true } } : {})
  });
}
