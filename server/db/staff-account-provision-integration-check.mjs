import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabasePool } from "./pool.mjs";
import { createDatabaseContext } from "./transaction-context.mjs";
import { createStaffRepository } from "../repositories/staff-repository.mjs";
import { createStaffDirectoryService } from "../services/staff-directory-service.mjs";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for staff account integration checks.");
const pool = createDatabasePool();
const context = createDatabaseContext(pool);
const runId = randomUUID();
const managerStaffId = randomUUID();
const managerAccountId = randomUUID();
const managerSubject = "elrazi-local:" + randomUUID();
const roleCode = "CI_STAFF_PROVISION_" + runId.replace(/-/g, "").slice(0, 10).toUpperCase();
const requestId = randomUUID();
const loginIdentifier = "ci.staff." + runId + "@example.invalid";
const temporaryBytes = Buffer.from("synthetic-one-time-staff-credential");
const temporaryPassword = temporaryBytes.toString("base64url");
let staffId = null;
let accountId = null;

try {
  const rootRole = await pool.query("SELECT id FROM roles WHERE code = 'ELRAZI_SECURITY_ADMIN'");
  assert.equal(rootRole.rowCount, 1, "protected security administrator role must be installed");
  const delegated = await pool.query(
    "SELECT code FROM permissions WHERE code NOT IN ('security.admin', 'staff.manage', 'staff.roles.manage') ORDER BY code LIMIT 1"
  );
  assert.equal(delegated.rowCount, 1, "at least one ordinary permission must exist");
  const delegatedPermission = delegated.rows[0].code;

  await pool.query(`
    INSERT INTO staff_accounts (id, auth_subject, display_name, email, is_active, mfa_required)
    VALUES ($1, $2, 'Synthetic Provisioning Manager', 'manager@example.invalid', true, true)
  `, [managerStaffId, managerSubject]);
  await pool.query(`
    INSERT INTO identity_accounts (
      id, account_type, login_identifier, login_identifier_normalized, password_hash,
      staff_id, status, must_change_password, mfa_required, mfa_enabled
    )
    VALUES ($1, 'STAFF', $2, lower($2), '$argon2id$integration-manager', $3, 'ACTIVE', false, true, false)
  `, [managerAccountId, "ci.manager." + runId + "@example.invalid", managerStaffId]);
  await pool.query(
    "INSERT INTO staff_role_assignments (staff_id, role_id, college_id, department_id) VALUES ($1, $2, NULL, NULL)",
    [managerStaffId, rootRole.rows[0].id]
  );
  await pool.query("INSERT INTO roles (code, name, description) VALUES ($1, 'CI Staff Provision Role', 'Temporary integration role')", [roleCode]);
  await pool.query(`
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT role.id, permission.id FROM roles role CROSS JOIN permissions permission
    WHERE role.code = $1 AND permission.code = $2
  `, [roleCode, delegatedPermission]);

  const actorPermissions = await pool.query(`
    SELECT permission.code
    FROM staff_role_assignments assignment
    JOIN role_permissions mapping ON mapping.role_id = assignment.role_id
    JOIN permissions permission ON permission.id = mapping.permission_id
    WHERE assignment.staff_id = $1 AND assignment.revoked_at IS NULL
    ORDER BY permission.code
  `, [managerStaffId]);
  const managerPrincipal = {
    type: "STAFF",
    staffId: managerStaffId,
    assignments: [{
      isActive: true,
      collegeId: null,
      departmentId: null,
      permissions: actorPermissions.rows.map(row => row.code)
    }]
  };
  const service = createStaffDirectoryService({
    staffRepository: createStaffRepository(context.pool),
    passwordHasher: { async hash(value) {
      assert.equal(value, temporaryPassword);
      return "$argon2id$integration-provisioned-account";
    }},
    randomBytesImpl: () => temporaryBytes
  });

  const created = await context.run(managerPrincipal, () => service.createAccount({
    principal: managerPrincipal,
    displayName: "  Synthetic Invited Staff  ",
    email: "new.staff@example.invalid",
    loginIdentifier,
    roleCode,
    collegeId: null,
    departmentId: null,
    requestId
  }));
  staffId = created.staffId;
  accountId = created.accountId;
  assert.equal(created.temporaryPassword, temporaryPassword);
  assert.equal(created.passwordChangeRequired, true);
  assert.equal(created.mfaEnrollmentRequired, true);

  const persisted = await pool.query(`
    SELECT staff.id AS staff_id, staff.is_active, staff.mfa_required AS staff_mfa_required,
      account.id AS account_id, account.login_identifier_normalized, account.status,
      account.must_change_password, account.mfa_required, account.mfa_enabled,
      assignment.id AS assignment_id, assignment.college_id, assignment.department_id,
      role.code AS role_code
    FROM staff_accounts staff
    JOIN identity_accounts account ON account.staff_id = staff.id AND account.account_type = 'STAFF'
    JOIN staff_role_assignments assignment ON assignment.staff_id = staff.id AND assignment.revoked_at IS NULL
    JOIN roles role ON role.id = assignment.role_id
    WHERE staff.id = $1
  `, [staffId]);
  assert.equal(persisted.rowCount, 1);
  const row = persisted.rows[0];
  assert.equal(row.is_active, true);
  assert.equal(row.staff_mfa_required, true);
  assert.equal(row.account_id, accountId);
  assert.equal(row.login_identifier_normalized, loginIdentifier.toLowerCase());
  assert.equal(row.status, "ACTIVE");
  assert.equal(row.must_change_password, true);
  assert.equal(row.mfa_required, true);
  assert.equal(row.mfa_enabled, false);
  assert.equal(row.college_id, null);
  assert.equal(row.department_id, null);
  assert.equal(row.role_code, roleCode);

  const password = await pool.query("SELECT password_hash FROM identity_accounts WHERE id = $1", [accountId]);
  assert.equal(password.rows[0].password_hash, "$argon2id$integration-provisioned-account");
  assert.notEqual(password.rows[0].password_hash, temporaryPassword);
  const audit = await pool.query(`
    SELECT event_code, outcome, actor_account_id, target_account_id, metadata::text AS metadata
    FROM identity_audit_events WHERE request_id = $1
  `, [requestId]);
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].event_code, "STAFF_ACCOUNT_PROVISIONED");
  assert.equal(audit.rows[0].outcome, "SUCCESS");
  assert.equal(audit.rows[0].actor_account_id, managerAccountId);
  assert.equal(audit.rows[0].target_account_id, accountId);
  assert.equal(audit.rows[0].metadata.includes(temporaryPassword), false);
  assert.equal(audit.rows[0].metadata.includes("$argon2id$"), false);

  await assert.rejects(
    context.run(managerPrincipal, () => service.createAccount({
      principal: managerPrincipal, displayName: "Duplicate Login", email: null,
      loginIdentifier, roleCode, collegeId: null, departmentId: null, requestId: randomUUID()
    })),
    { code: "STAFF_LOGIN_IDENTIFIER_EXISTS" }
  );
  const duplicates = await pool.query(
    "SELECT COUNT(*)::integer AS count FROM identity_accounts WHERE login_identifier_normalized = lower($1)",
    [loginIdentifier]
  );
  assert.equal(duplicates.rows[0].count, 1);

  process.stdout.write("PostgreSQL staff provisioning checks passed: scoped permissions, Argon2id hash only, forced password change, required MFA, one initial role, one audit event and duplicate-login rollback.\n");
} finally {
  if (staffId || accountId) {
    await pool.query("DELETE FROM identity_audit_events WHERE target_account_id = $1 OR request_id = $2", [accountId, requestId]);
    if (staffId) await pool.query("DELETE FROM staff_role_assignments WHERE staff_id = $1", [staffId]);
    if (accountId) await pool.query("DELETE FROM identity_accounts WHERE id = $1", [accountId]);
    if (staffId) await pool.query("DELETE FROM staff_accounts WHERE id = $1", [staffId]);
  }
  await pool.query("DELETE FROM identity_audit_events WHERE actor_account_id = $1", [managerAccountId]);
  await pool.query("DELETE FROM staff_role_assignments WHERE staff_id = $1", [managerStaffId]);
  await pool.query("DELETE FROM identity_accounts WHERE id = $1", [managerAccountId]);
  await pool.query("DELETE FROM staff_accounts WHERE id = $1", [managerStaffId]);
  await pool.query("DELETE FROM roles WHERE code = $1", [roleCode]);
  await pool.end();
}
