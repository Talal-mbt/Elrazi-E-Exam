import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export const MIGRATIONS = [
  ["001-core-schema", "../../docs/architecture/001-core-schema.sql"],
  ["002-integrity-and-history", "../../docs/architecture/002-integrity-and-history.sql"],
  ["003-authentication", "../../docs/architecture/003-authentication.sql"],
  ["004-attempt-hardening", "../../docs/architecture/004-attempt-hardening.sql"],
  ["005-question-provenance", "../../docs/architecture/005-question-provenance.sql"],
  ["006-encrypted-import-staging", "../../docs/architecture/006-encrypted-import-staging.sql"],
  ["007-identity-field-encryption", "../../docs/architecture/007-identity-field-encryption.sql"],
  ["008-data-import-permissions", "../../docs/architecture/008-data-import-permissions.sql"],
  ["009-keyed-import-fingerprints", "../../docs/architecture/009-keyed-import-fingerprints.sql"],
  ["010-import-review-approval", "../../docs/architecture/010-import-review-approval.sql"],
  ["011-demo-data-provenance", "../../docs/architecture/011-demo-data-provenance.sql"],
  ["012-programme-specializations-and-curricula", "../../docs/architecture/012-programme-specializations-and-curricula.sql"],
  ["013-student-registration-and-lifecycle", "../../docs/architecture/013-student-registration-and-lifecycle.sql"],
  ["014-admin-only-results", "../../docs/architecture/014-admin-only-results.sql"],
  ["015-transaction-context-functions", "../../docs/architecture/015-transaction-context-functions.sql"],
  ["016-idempotency-actor-rls", "../../docs/architecture/016-idempotency-actor-rls.sql"],
  ["017-question-bank-version-history", "../../docs/architecture/017-question-bank-version-history.sql"],
  ["018-api-rate-limit-buckets", "../../docs/architecture/018-api-rate-limit-buckets.sql"],
  ["019-rate-limit-actor-rls", "../../docs/architecture/019-rate-limit-actor-rls.sql"],
  ["020-rate-limit-maintenance-function", "../../docs/architecture/020-rate-limit-maintenance-function.sql"],
  ["021-local-university-identity", "../../docs/architecture/021-local-university-identity.sql"],
  ["022-identity-mfa-challenges", "../../docs/architecture/022-identity-mfa-challenges.sql"],
  ["023-exam-close-and-result-publication-permissions", "../../docs/architecture/023-exam-close-and-result-publication-permissions.sql"],
  ["024-question-bank-bulk-import", "../../docs/architecture/024-question-bank-bulk-import.sql"],
  ["025-student-lifecycle-management-permission", "../../docs/architecture/025-student-lifecycle-management-permission.sql"],
  ["026-staff-directory-permission", "../../docs/architecture/026-staff-directory-permission.sql"],
  ["027-staff-mfa-enrollment-session", "../../docs/architecture/027-staff-mfa-enrollment-session.sql"],
  ["028-staff-account-management-permissions", "../../docs/architecture/028-staff-account-management-permissions.sql"],
  ["029-security-admin-bootstrap", "../../docs/architecture/029-security-admin-bootstrap.sql"],
  ["030-pre-auth-login-rate-limits", "../../docs/architecture/030-pre-auth-login-rate-limits.sql"]
];

const checksum = (content) => createHash("sha256").update(content).digest("hex");

export async function applyMigrations({ pool, loadMigration = (path) => readFile(new URL(path, import.meta.url), "utf8"), ownerRole = null }) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required.");
  const client = await pool.connect();
  const applied = [];
  try {
    if (ownerRole != null) {
      if (typeof ownerRole !== "string" || !/^[a-z_][a-z0-9_]{0,62}$/.test(ownerRole)) {
        throw new TypeError("ownerRole must be a safe PostgreSQL role identifier.");
      }
      await client.query(`SET ROLE "${ownerRole}"`);
    }
    await client.query("SELECT pg_advisory_lock(hashtext($1))", ["elrazi-e-exam-schema-migrations"]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        migration_id text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    for (const [id, path] of MIGRATIONS) {
      const sql = await loadMigration(path);
      const digest = checksum(sql);
      const previous = await client.query(
        "SELECT checksum FROM public.schema_migrations WHERE migration_id = $1",
        [id]
      );
      if (previous.rows?.length) {
        if (previous.rows[0].checksum !== digest) {
          throw Object.assign(new Error("MIGRATION_CHECKSUM_MISMATCH: " + id), {
            code: "MIGRATION_CHECKSUM_MISMATCH",
            migrationId: id
          });
        }
        continue;
      }
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO public.schema_migrations (migration_id, checksum) VALUES ($1, $2)",
          [id, digest]
        );
        applied.push(id);
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original migration error */ }
        throw error;
      }
    }
    return { applied, count: applied.length };
  } finally {
    try { await client.query("SELECT pg_advisory_unlock(hashtext($1))", ["elrazi-e-exam-schema-migrations"]); }
    finally { client.release(); }
  }
}
