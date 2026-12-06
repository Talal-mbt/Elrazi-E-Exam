import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabasePool } from "./pool.mjs";
import { bootstrapInitialSecurityAdministrator } from "../auth/security-admin-bootstrap.mjs";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for bootstrap integration checks.");
const pool = createDatabasePool();
const runId = randomUUID();
const candidates = [
  { displayName: "Synthetic Security Admin A", loginIdentifier: "bootstrap-a-" + runId },
  { displayName: "Synthetic Security Admin B", loginIdentifier: "bootstrap-b-" + runId }
];
let created = null;

try {
  const outcomes = await Promise.allSettled(candidates.map((candidate) =>
    bootstrapInitialSecurityAdministrator({
      pool,
      ownerRole: "postgres",
      displayName: candidate.displayName,
      email: null,
      loginIdentifier: candidate.loginIdentifier,
      passwordHash: "$argon2id$integration-fixture$" + runId,
      requestId: randomUUID()
    })
  ));
  const successes = outcomes.filter((outcome) => outcome.status === "fulfilled");
  const failures = outcomes.filter((outcome) => outcome.status === "rejected");
  assert.equal(successes.length, 1, "exactly one concurrent initial bootstrap must succeed");
  assert.equal(failures.length, 1, "the concurrent replay must be denied");
  assert.equal(failures[0].reason?.code, "SECURITY_ADMIN_BOOTSTRAP_ALREADY_CONSUMED");
  created = successes[0].value;

  const persisted = await pool.query(`
    SELECT staff.id AS staff_id, staff.is_active, staff.mfa_required AS staff_mfa_required,
      account.id AS account_id, account.status, account.must_change_password,
      account.mfa_required, account.mfa_enabled, assignment.college_id, assignment.department_id,
      role.code AS role_code, state.request_id
    FROM staff_accounts staff
    JOIN identity_accounts account ON account.staff_id = staff.id AND account.account_type = 'STAFF'
    JOIN staff_role_assignments assignment ON assignment.staff_id = staff.id AND assignment.revoked_at IS NULL
    JOIN roles role ON role.id = assignment.role_id
    JOIN security_bootstrap_state state ON state.bootstrapped_staff_id = staff.id
    WHERE staff.id = $1
  `, [created.staffId]);
  assert.equal(persisted.rowCount, 1);
  const row = persisted.rows[0];
  assert.equal(row.is_active, true);
  assert.equal(row.staff_mfa_required, true);
  assert.equal(row.status, "ACTIVE");
  assert.equal(row.must_change_password, true);
  assert.equal(row.mfa_required, true);
  assert.equal(row.mfa_enabled, false);
  assert.equal(row.college_id, null);
  assert.equal(row.department_id, null);
  assert.equal(row.role_code, "ELRAZI_SECURITY_ADMIN");

  const permissionSet = await pool.query(`
    SELECT COUNT(DISTINCT permission.code)::integer AS actual,
      (SELECT COUNT(*)::integer FROM permissions) AS expected,
      BOOL_OR(permission.code = 'security.admin') AS has_security_admin,
      BOOL_OR(permission.code = 'staff.manage') AS has_staff_manage,
      BOOL_OR(permission.code = 'staff.roles.manage') AS has_role_management
    FROM staff_role_assignments assignment
    JOIN role_permissions mapping ON mapping.role_id = assignment.role_id
    JOIN permissions permission ON permission.id = mapping.permission_id
    WHERE assignment.staff_id = $1 AND assignment.revoked_at IS NULL
  `, [created.staffId]);
  assert.equal(permissionSet.rows[0].actual, permissionSet.rows[0].expected);
  assert.equal(permissionSet.rows[0].has_security_admin, true);
  assert.equal(permissionSet.rows[0].has_staff_manage, true);
  assert.equal(permissionSet.rows[0].has_role_management, true);

  const audit = await pool.query(`
    SELECT event_code, outcome, actor_account_id, target_account_id
    FROM identity_audit_events WHERE request_id = $1
  `, [created.requestId]);
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].event_code, "INITIAL_SECURITY_ADMIN_BOOTSTRAPPED");
  assert.equal(audit.rows[0].outcome, "SUCCESS");
  assert.equal(audit.rows[0].actor_account_id, null);
  assert.equal(audit.rows[0].target_account_id, created.accountId);

  process.stdout.write("PostgreSQL initial security administrator bootstrap checks passed: atomic one-time claim, global protected role, full permission map, forced password change, mandatory MFA and audit.\n");
} finally {
  if (created) {
    // This is an isolated disposable CI database; truncate bypasses row triggers and resets the one-time test sentinel.
    await pool.query("TRUNCATE TABLE security_bootstrap_state");
    await pool.query("DELETE FROM identity_audit_events WHERE target_account_id = $1", [created.accountId]);
    await pool.query("DELETE FROM staff_role_assignments WHERE staff_id = $1", [created.staffId]);
    await pool.query("DELETE FROM identity_accounts WHERE id = $1", [created.accountId]);
    await pool.query("DELETE FROM staff_accounts WHERE id = $1", [created.staffId]);
  }
  await pool.end();
}
