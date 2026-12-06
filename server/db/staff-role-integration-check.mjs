import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabasePool } from "./pool.mjs";
import { createDatabaseContext } from "./transaction-context.mjs";
import { createStaffRepository } from "../repositories/staff-repository.mjs";
import { createStaffDirectoryService } from "../services/staff-directory-service.mjs";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for staff-role integration checks.");

const pool = createDatabasePool();
const context = createDatabaseContext(pool);
const repository = createStaffRepository(context.pool);
const service = createStaffDirectoryService({ staffRepository: repository });

const ids = {
  college: randomUUID(),
  department: randomUUID(),
  manager: randomUUID(),
  target: randomUUID(),
  managerAccount: randomUUID(),
  targetAccount: randomUUID(),
  role: randomUUID(),
  deniedRole: randomUUID(),
  protectedRole: randomUUID(),
  readPermission: randomUUID(),
  managePermission: randomUUID(),
  deniedPermission: randomUUID(),
  noAuditManager: randomUUID()
};
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const roleCode = "CI_STAFF_ROLE_" + suffix.toUpperCase();
const deniedRoleCode = "CI_STAFF_DENIED_" + suffix.toUpperCase();
const protectedRoleCode = "CI_STAFF_PROTECTED_" + suffix.toUpperCase();
const readCode = "ci.staff.role.read." + suffix;
const manageCode = "ci.staff.role.monitor." + suffix;
const deniedCode = "ci.staff.role.denied." + suffix;
const principal = {
  type: "STAFF",
  staffId: ids.manager,
  assignments: [{
    isActive: true,
    collegeId: ids.college,
    departmentId: ids.department,
    permissions: ["staff.roles.manage", readCode, manageCode]
  }]
};
const targetStaffId = ids.target;

try {
  await pool.query(`
    INSERT INTO colleges (id, code, name_ar, name_en, is_active)
    VALUES ($1, $2, 'كلية اختبار', 'Integration Test College', true)
  `, [ids.college, "CI-" + suffix]);
  await pool.query(`
    INSERT INTO departments (id, college_id, code, name_ar, name_en, is_active)
    VALUES ($1, $2, $3, 'قسم اختبار', 'Integration Test Department', true)
  `, [ids.department, ids.college, "CI-" + suffix]);

  await pool.query(`
    INSERT INTO staff_accounts (id, auth_subject, display_name, email, is_active)
    VALUES
      ($1, $2, 'CI Role Manager', $3, true),
      ($4, $5, 'CI Role Target', $6, true)
  `, [
    ids.manager, "ci-role-manager-" + suffix, "ci-manager-" + suffix + "@example.test",
    ids.target, "ci-role-target-" + suffix, "ci-target-" + suffix + "@example.test"
  ]);
  await pool.query(`
    INSERT INTO identity_accounts
      (id, account_type, login_identifier, login_identifier_normalized,
       password_hash, staff_id, status, must_change_password, mfa_required, mfa_enabled)
    VALUES
      ($1, 'STAFF', $2, $2, '$argon2id$ci-placeholder', $3, 'ACTIVE', false, true, false),
      ($4, 'STAFF', $5, $5, '$argon2id$ci-placeholder', $6, 'ACTIVE', false, true, false)
  `, [
    ids.managerAccount, "ci-manager-" + suffix, ids.manager,
    ids.targetAccount, "ci-target-" + suffix, ids.target
  ]);

  await pool.query(`
    INSERT INTO permissions (id, code, description) VALUES
      ($1, $2, 'Synthetic permission for staff role integration test'),
      ($3, $4, 'Synthetic permission for staff role integration test'),
      ($5, $6, 'Synthetic permission not held by actor')
  `, [ids.readPermission, readCode, ids.managePermission, manageCode, ids.deniedPermission, deniedCode]);
  await pool.query(`
    INSERT INTO roles (id, code, name, description) VALUES
      ($1, $2, 'CI role assignment test', 'Temporary synthetic integration role'),
      ($3, $4, 'CI denied role test', 'Temporary synthetic denied role'),
      ($5, $6, 'CI protected role test', 'Temporary synthetic protected role')
  `, [ids.role, roleCode, ids.deniedRole, deniedRoleCode, ids.protectedRole, protectedRoleCode]);
  const securityAdmin = await pool.query("SELECT id FROM permissions WHERE code = 'security.admin' LIMIT 1");
  assert.equal(securityAdmin.rowCount, 1, "security.admin permission should be provisioned by migration 028");
  await pool.query(`
    INSERT INTO role_permissions (role_id, permission_id) VALUES
      ($1, $2), ($1, $3), ($4, $5), ($6, $7)
  `, [ids.role, ids.readPermission, ids.managePermission, ids.deniedRole, ids.deniedPermission, ids.protectedRole, securityAdmin.rows[0].id]);

  const assigned = await context.run(principal, () => service.assignRole({
    principal,
    targetStaffId,
    roleCode,
    collegeId: ids.college,
    departmentId: ids.department,
    requestId: "ci-staff-role-assign-" + suffix
  }));
  assert.equal(assigned.roleCode, roleCode);
  assert.ok(assigned.assignmentId);

  const persisted = await pool.query(`
    SELECT sra.id, sra.college_id, sra.department_id, r.code,
      array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL) AS permissions
    FROM staff_role_assignments sra
    JOIN roles r ON r.id = sra.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions p ON p.id = rp.permission_id
    WHERE sra.id = $1 AND sra.staff_id = $2 AND sra.revoked_at IS NULL
    GROUP BY sra.id, r.code
  `, [assigned.assignmentId, ids.target]);
  assert.equal(persisted.rowCount, 1, "role assignment should be persisted");
  assert.equal(persisted.rows[0].code, roleCode);
  assert.equal(persisted.rows[0].college_id, ids.college);
  assert.equal(persisted.rows[0].department_id, ids.department);
  assert.deepEqual(persisted.rows[0].permissions, [readCode, manageCode].sort());

  const auditAssigned = await pool.query(`
    SELECT count(*)::integer AS count FROM identity_audit_events
    WHERE actor_account_id = $1 AND target_account_id = $2 AND event_code = 'STAFF_ROLE_ASSIGNED'
      AND request_id = $3
  `, [ids.managerAccount, ids.targetAccount, "ci-staff-role-assign-" + suffix]);
  assert.equal(Number(auditAssigned.rows[0].count), 1, "role assignment must create exactly one audit event");

  await assert.rejects(context.run(principal, () => service.assignRole({
    principal, targetStaffId, roleCode, collegeId: ids.college, departmentId: ids.department
  })), { code: "STAFF_ROLE_ALREADY_ASSIGNED" });

  await assert.rejects(context.run(principal, () => service.assignRole({
    principal, targetStaffId, roleCode: deniedRoleCode, collegeId: ids.college, departmentId: ids.department
  })), { code: "STAFF_ROLE_NOT_ASSIGNABLE" });

  await assert.rejects(context.run(principal, () => service.assignRole({
    principal, targetStaffId, roleCode: protectedRoleCode, collegeId: ids.college, departmentId: ids.department
  })), { code: "PROTECTED_STAFF_ROLE" });

  await assert.rejects(context.run(principal, () => service.assignRole({
    principal, targetStaffId, roleCode, collegeId: randomUUID(), departmentId: randomUUID()
  })), { code: "FORBIDDEN" });

  await assert.rejects(context.run(principal, () => service.assignRole({
    principal, targetStaffId: ids.manager, roleCode, collegeId: ids.college, departmentId: ids.department
  })), { code: "SELF_ROLE_ASSIGNMENT_NOT_ALLOWED" });

  const revoked = await context.run(principal, () => service.revokeRole({
    principal,
    targetStaffId,
    assignmentId: assigned.assignmentId,
    requestId: "ci-staff-role-revoke-" + suffix
  }));
  assert.equal(revoked.revoked, true);

  const noAuditPrincipal = {
    ...principal,
    staffId: ids.noAuditManager
  };
  await assert.rejects(context.run(noAuditPrincipal, () => service.assignRole({
    principal: noAuditPrincipal, targetStaffId, roleCode, collegeId: ids.college,
    departmentId: ids.department, requestId: "ci-staff-role-audit-rollback-" + suffix
  })), { code: "STAFF_ROLE_AUDIT_FAILED" });
  const rolledBackAssignment = await pool.query(`
    SELECT count(*)::integer AS count
    FROM staff_role_assignments sra JOIN roles r ON r.id = sra.role_id
    WHERE sra.staff_id = $1 AND r.code = $2 AND sra.revoked_at IS NULL
  `, [ids.target, roleCode]);
  assert.equal(Number(rolledBackAssignment.rows[0].count), 0, "failed audit must roll back the role grant");

  const persistedRevocation = await pool.query(
    "SELECT revoked_at FROM staff_role_assignments WHERE id = $1 AND staff_id = $2",
    [assigned.assignmentId, ids.target]
  );
  assert.ok(persistedRevocation.rows[0]?.revoked_at, "role assignment must be soft-revoked");

  const auditRevoked = await pool.query(`
    SELECT count(*)::integer AS count FROM identity_audit_events
    WHERE actor_account_id = $1 AND target_account_id = $2 AND event_code = 'STAFF_ROLE_REVOKED'
      AND request_id = $3
  `, [ids.managerAccount, ids.targetAccount, "ci-staff-role-revoke-" + suffix]);
  assert.equal(Number(auditRevoked.rows[0].count), 1, "role revocation must create exactly one audit event");

  await assert.rejects(context.run(principal, () => service.revokeRole({
    principal, targetStaffId: ids.manager,
    assignmentId: assigned.assignmentId
  })), { code: "SELF_ROLE_ASSIGNMENT_NOT_ALLOWED" });

  process.stdout.write("PostgreSQL staff-role integration checks passed: scoped grant, persistence, audit, duplicate denial, delegated permission ceiling, protected role denial, cross-scope denial, self-escalation denial, audit rollback and revocation.\\n");
} finally {
  await pool.query(`
    DELETE FROM identity_audit_events
    WHERE actor_account_id = ANY($1::uuid[]) OR target_account_id = ANY($1::uuid[])
  `, [[ids.managerAccount, ids.targetAccount]]);
  await pool.query("DELETE FROM identity_accounts WHERE id = ANY($1::uuid[])", [[ids.managerAccount, ids.targetAccount]]);
  await pool.query("DELETE FROM staff_accounts WHERE id = ANY($1::uuid[])", [[ids.manager, ids.target]]);
  await pool.query("DELETE FROM roles WHERE id = ANY($1::uuid[])", [[ids.role, ids.deniedRole, ids.protectedRole]]);
  await pool.query("DELETE FROM permissions WHERE id = ANY($1::uuid[])", [[ids.readPermission, ids.managePermission, ids.deniedPermission]]);
  await pool.query("DELETE FROM departments WHERE id = $1", [ids.department]);
  await pool.query("DELETE FROM colleges WHERE id = $1", [ids.college]);
  await pool.end();
}
