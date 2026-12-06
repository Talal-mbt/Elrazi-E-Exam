import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createDatabasePool } from "./pool.mjs";

const pool = createDatabasePool();
try {
  const counts = await pool.query(`
    SELECT
      (SELECT count(*) FROM colleges WHERE is_demo) AS colleges,
      (SELECT count(*) FROM departments WHERE is_demo) AS departments,
      (SELECT count(*) FROM programmes WHERE is_demo) AS programmes,
      (SELECT count(*) FROM programme_curricula WHERE is_demo) AS curricula,
      (SELECT count(*) FROM programme_specializations WHERE is_demo) AS specializations,
      (SELECT count(*) FROM cohorts WHERE is_demo) AS cohorts,
      (SELECT count(*) FROM students WHERE is_demo) AS students,
      (SELECT count(*) FROM courses WHERE is_demo) AS courses,
      (SELECT count(*) FROM course_offerings WHERE is_demo) AS course_offerings,
      (SELECT count(*) FROM course_registrations WHERE is_demo) AS registrations,
      (SELECT count(*) FROM student_academic_history WHERE is_demo) AS history,
      (SELECT count(*) FROM programmes WHERE is_demo AND duration_is_provisional) AS provisional_programmes
  `);
  const row = counts.rows[0];
  const expected = {
    colleges: 9, departments: 9, programmes: 8, curricula: 8,
    specializations: 8, cohorts: 35, students: 12000, courses: 140,
    course_offerings: 760, registrations: 48000, history: 32250,
    provisional_programmes: 2
  };
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(Number(row[key]), value, `Unexpected demo ${key} count`);
  }

  const invalidLinks = await pool.query(`
    SELECT count(*) AS total
    FROM courses c
    JOIN programmes p ON p.id=c.programme_id
    WHERE c.is_demo AND (
      c.curriculum_id IS NULL OR c.specialization_id IS NULL OR
      NOT EXISTS (SELECT 1 FROM programme_curricula pc WHERE pc.id=c.curriculum_id AND pc.programme_id=c.programme_id) OR
      NOT EXISTS (SELECT 1 FROM programme_specializations ps WHERE ps.id=c.specialization_id AND ps.programme_id=c.programme_id)
    )
  `);
  assert.equal(Number(invalidLinks.rows[0].total), 0, "Every demo course must link to its programme curriculum and specialization");

  const sample = await pool.query(
    "SELECT student_number FROM students WHERE student_number=$1 AND is_demo=true",
    ["DEMO-MED-2022-0001"]
  );
  assert.equal(sample.rowCount, 1, "Expected stable sample student number");

  const registry = await pool.query(
    "SELECT expected_students, actual_students FROM demo_dataset_registry WHERE seed_key=$1",
    ["ELRAZI-12000-STUDENTS"]
  );
  assert.equal(registry.rowCount, 1);
  assert.equal(Number(registry.rows[0].expected_students), 12000);
  assert.equal(Number(registry.rows[0].actual_students), 12000);

  // Atomic shared counter: simultaneous calls must receive unique, monotonic hit counts.
  const bucketDigest = randomBytes(32);
  const concurrentHits = await Promise.all(Array.from({ length: 72 }, () =>
    pool.query(
      "SELECT allowed, hit_count, retry_after_seconds FROM public.consume_identity_login_rate_limit($1, $2, $3, $4)",
      ["IP", bucketDigest, 60, 300]
    )
  ));
  const hitCounts = concurrentHits.map(result => Number(result.rows[0].hit_count)).sort((a, b) => a - b);
  assert.deepEqual(hitCounts, Array.from({ length: 72 }, (_, index) => index + 1));
  assert.equal(concurrentHits.filter(result => result.rows[0].allowed === true).length, 60);
  assert.equal(concurrentHits.filter(result => result.rows[0].allowed === false).length, 12);
  assert.ok(concurrentHits.every(result => Number(result.rows[0].retry_after_seconds) > 0));

  // IP and identifier buckets remain separate even when the digest is the same.
  const identifierBucket = await pool.query(
    "SELECT allowed, hit_count FROM public.consume_identity_login_rate_limit($1, $2, $3, $4)",
    ["IDENTIFIER", bucketDigest, 8, 900]
  );
  assert.equal(identifierBucket.rows[0].allowed, true);
  assert.equal(Number(identifierBucket.rows[0].hit_count), 1);

  await assert.rejects(
    pool.query("SELECT * FROM public.consume_identity_login_rate_limit($1, $2, $3, $4)", ["IP", bucketDigest, 999, 300]),
    error => error.code === "22023"
  );

  const expiredDigest = randomBytes(32);
  const liveDigest = randomBytes(32);
  await pool.query(
    "INSERT INTO public.identity_login_rate_limit_buckets (bucket_type, bucket_hash, window_start, hit_count, expires_at) VALUES ('IP', $1, now() - interval '2 hours', 1, now() - interval '1 hour'), ('IP', $2, now(), 1, now() + interval '1 hour')",
    [expiredDigest, liveDigest]
  );
  const cleanup = await pool.query("SELECT public.cleanup_expired_identity_login_rate_limit_buckets() AS deleted");
  assert.ok(Number(cleanup.rows[0].deleted) >= 1);
  const live = await pool.query("SELECT count(*)::integer AS count FROM public.identity_login_rate_limit_buckets WHERE bucket_hash = $1", [liveDigest]);
  assert.equal(Number(live.rows[0].count), 1);

  const grants = await pool.query(`
    SELECT
      has_function_privilege('elrazi_api', 'public.consume_identity_login_rate_limit(text, bytea, integer, integer)', 'EXECUTE') AS api_can_consume,
      has_function_privilege('elrazi_api', 'public.cleanup_expired_identity_login_rate_limit_buckets()', 'EXECUTE') AS api_can_cleanup,
      has_function_privilege('elrazi_maintenance', 'public.cleanup_expired_identity_login_rate_limit_buckets()', 'EXECUTE') AS maintenance_can_cleanup,
      has_table_privilege('elrazi_api', 'public.identity_login_rate_limit_buckets', 'SELECT') AS api_can_select_table,
      has_table_privilege('elrazi_api', 'public.identity_login_rate_limit_buckets', 'INSERT') AS api_can_insert_table,
      has_table_privilege('elrazi_api', 'public.identity_login_rate_limit_buckets', 'UPDATE') AS api_can_update_table,
      has_table_privilege('elrazi_api', 'public.identity_login_rate_limit_buckets', 'DELETE') AS api_can_delete_table
  `);
  const grant = grants.rows[0];
  assert.equal(grant.api_can_consume, true);
  assert.equal(grant.api_can_cleanup, false);
  assert.equal(grant.maintenance_can_cleanup, true);
  assert.equal(grant.api_can_select_table, false);
  assert.equal(grant.api_can_insert_table, false);
  assert.equal(grant.api_can_update_table, false);
  assert.equal(grant.api_can_delete_table, false);

  const publicExecute = await pool.query(`
    SELECT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) privilege
      WHERE p.oid = 'public.consume_identity_login_rate_limit(text, bytea, integer, integer)'::regprocedure
        AND privilege.grantee = 0 AND privilege.privilege_type = 'EXECUTE'
    ) AS public_can_consume
  `);
  assert.equal(publicExecute.rows[0].public_can_consume, false);

  const definerConfig = await pool.query(`
    SELECT p.proname, p.proconfig
    FROM pg_catalog.pg_proc p
    WHERE p.oid IN (
      'public.consume_identity_login_rate_limit(text, bytea, integer, integer)'::regprocedure,
      'public.cleanup_expired_identity_login_rate_limit_buckets()'::regprocedure
    )
  `);
  assert.equal(definerConfig.rowCount, 2);
  assert.ok(definerConfig.rows.every(row => row.proconfig?.includes("search_path=pg_catalog")));

  await pool.query(
    "DELETE FROM public.identity_login_rate_limit_buckets WHERE bucket_hash = $1 OR bucket_hash = $2",
    [bucketDigest, liveDigest]
  );

  process.stdout.write("Demo database integration verified: " + JSON.stringify(expected) + "\n");
} finally {
  await pool.end();
}
