import { randomUUID } from "node:crypto";
import { createDatabasePool } from "./pool.mjs";
import { createRateLimiter } from "../http/rate-limiter.mjs";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for RLS integration checks.");
const pool = createDatabasePool();
const role = "elrazi_rls_test";
const actorA = randomUUID();
const actorB = randomUUID();
const recordA = randomUUID();
const recordB = randomUUID();
const records = [recordA, recordB];
const client = await pool.connect();

try {
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
        CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      END IF;
    END
    $$;
  `);
  await client.query("ALTER ROLE elrazi_rls_test NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS");
  await client.query("GRANT USAGE ON SCHEMA public TO elrazi_rls_test");
  await client.query("GRANT SELECT, INSERT, UPDATE, DELETE ON api_idempotency_records TO elrazi_rls_test");
  await client.query("GRANT EXECUTE ON FUNCTION public.app_actor_type(), public.app_actor_id() TO elrazi_rls_test");
  await client.query("GRANT SELECT, INSERT, UPDATE ON api_rate_limit_buckets TO elrazi_rls_test");

  const roleCheck = await client.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1", [role]);
  if (roleCheck.rows[0]?.rolsuper || roleCheck.rows[0]?.rolbypassrls) {
    throw new Error("RLS_TEST_ROLE_HAS_PRIVILEGED_BYPASS");
  }

  await client.query(`
    INSERT INTO api_idempotency_records
      (id, principal_type, principal_id, route_key, idempotency_key, request_hash, expires_at)
    VALUES
      ($1, 'STUDENT', $2, 'rls-integration-test', $3, $4, now() + interval '1 hour'),
      ($5, 'STUDENT', $6, 'rls-integration-test', $7, $8, now() + interval '1 hour')
  `, [recordA, actorA, randomUUID(), Buffer.alloc(32, 1), recordB, actorB, randomUUID(), Buffer.alloc(32, 2)]);

  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE elrazi_rls_test");
  await client.query("SELECT set_config('app.actor_type', 'STUDENT', true), set_config('app.actor_id', $1, true)", [actorA]);
  const own = await client.query("SELECT id FROM api_idempotency_records WHERE route_key = 'rls-integration-test'");
  if (own.rows.length !== 1 || own.rows[0].id !== recordA) throw new Error("RLS_ACTOR_READ_ISOLATION_FAILED");

  await client.query("SAVEPOINT rejected_foreign_insert");
  let denied = false;
  try {
    await client.query(`
      INSERT INTO api_idempotency_records
        (principal_type, principal_id, route_key, idempotency_key, request_hash, expires_at)
      VALUES ('STUDENT', $1, 'rls-integration-test', $2, $3, now() + interval '1 hour')
    `, [actorB, randomUUID(), Buffer.alloc(32, 3)]);
  } catch (error) {
    denied = error.code === "42501";
    await client.query("ROLLBACK TO SAVEPOINT rejected_foreign_insert");
  }
  if (!denied) throw new Error("RLS_FOREIGN_ACTOR_WRITE_WAS_NOT_DENIED");
  await client.query("ROLLBACK");

  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE elrazi_rls_test");
  const noContext = await client.query("SELECT id FROM api_idempotency_records WHERE route_key = 'rls-integration-test'");
  if (noContext.rows.length !== 0) throw new Error("RLS_MISSING_CONTEXT_DID_NOT_DENY");
  await client.query("ROLLBACK");

  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE elrazi_rls_test");
  await client.query("SELECT set_config('app.actor_type', 'STAFF', true), set_config('app.actor_id', $1, true)", [actorA]);
  const wrongActorType = await client.query("SELECT id FROM api_idempotency_records WHERE route_key = 'rls-integration-test'");
  if (wrongActorType.rows.length !== 0) throw new Error("RLS_ACTOR_TYPE_ISOLATION_FAILED");
  await client.query("ROLLBACK");

  await client.query("DELETE FROM api_idempotency_records WHERE id = ANY($1::uuid[])", [records]);

  const rateActor = randomUUID();
  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE elrazi_rls_test");
  await client.query("SELECT set_config('app.actor_type', 'STUDENT', true), set_config('app.actor_id', $1, true)", [rateActor]);
  const limiter = createRateLimiter({ query: client.query.bind(client) });
  const rateResults = [];
  for (let index = 0; index < 7; index++) {
    rateResults.push(await limiter.consume({ principal: { type: "STUDENT", studentId: rateActor }, routeKey: "attempt-start" }));
  }
  if (rateResults.filter((item) => item.allowed).length !== 5 ||
      rateResults.filter((item) => !item.allowed).length !== 2) {
    throw new Error("POSTGRES_RATE_LIMIT_ATOMICITY_FAILED");
  }
  await client.query("SELECT set_config('app.actor_id', $1, true)", [actorB]);
  const isolated = await limiter.consume({ principal: { type: "STUDENT", studentId: actorB }, routeKey: "attempt-start" });
  if (!isolated.allowed) throw new Error("POSTGRES_RATE_LIMIT_ACTOR_ISOLATION_FAILED");
  const visibleRateBuckets = await client.query("SELECT actor_id FROM api_rate_limit_buckets WHERE route_key = $1", ["attempt-start"]);
  if (visibleRateBuckets.rows.length !== 1 || visibleRateBuckets.rows[0].actor_id !== actorB) {
    throw new Error("POSTGRES_RATE_LIMIT_RLS_READ_ISOLATION_FAILED");
  }
  await client.query("COMMIT");
  await client.query("DELETE FROM api_rate_limit_buckets WHERE actor_id = ANY($1::uuid[])", [[rateActor, actorB]]);
  const cleanupActor = randomUUID();
  await client.query(`
    INSERT INTO api_rate_limit_buckets
      (actor_type, actor_id, route_key, window_start, hit_count, expires_at)
    VALUES
      ('STUDENT',$1,'cleanup-expired',now()-interval '2 hours',1,now()-interval '1 hour'),
      ('STUDENT',$1,'cleanup-live',now(),1,now()+interval '1 hour')
  `, [cleanupActor]);
  const cleanupResult = await client.query("SELECT public.cleanup_expired_rate_limit_buckets() AS deleted");
  if (Number(cleanupResult.rows[0]?.deleted) < 1) throw new Error("RATE_LIMIT_MAINTENANCE_FUNCTION_FAILED");
  const liveBucket = await client.query("SELECT COUNT(*)::integer AS count FROM api_rate_limit_buckets WHERE actor_id=$1 AND route_key='cleanup-live'", [cleanupActor]);
  if (Number(liveBucket.rows[0]?.count) !== 1) throw new Error("RATE_LIMIT_MAINTENANCE_DELETED_LIVE_BUCKET");
  await client.query("DELETE FROM api_rate_limit_buckets WHERE actor_id=$1", [cleanupActor]);

  process.stdout.write("PostgreSQL security integration checks passed: actor RLS isolation, denied writes, missing context, actor type, and atomic per-actor rate limits.\\n");
} finally {
  try { await client.query("ROLLBACK"); } catch { /* no open transaction */ }
  try { await client.query("RESET ROLE"); } catch { /* connection may be in aborted transaction */ }
  client.release();
  await pool.end();
}
