import { randomUUID } from "node:crypto";

const fail = (code) => Object.assign(new Error(code), { code });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const protectedRoleCode = "ELRAZI_SECURITY_ADMIN";
const requiredPermissions = Object.freeze([
  "security.admin",
  "staff.manage",
  "staff.roles.manage",
  "staff.read",
  "system.settings.manage"
]);

function cleanText(value, maxLength, optional = false) {
  if (optional && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized && normalized.length <= maxLength ? normalized : null;
}

/**
 * Creates the first global security administrator outside the public HTTP API.
 * The caller must supply an Argon2id hash; this function never accepts plaintext
 * passwords, sends invitations, or exposes a credential.
 */
export async function bootstrapInitialSecurityAdministrator({
  pool,
  displayName,
  email = null,
  loginIdentifier,
  passwordHash,
  requestId = randomUUID(),
  ownerRole
}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required.");
  const name = cleanText(displayName, 160);
  const mail = cleanText(email, 254, true);
  const identifier = cleanText(loginIdentifier, 128);
  if (!name) throw fail("SECURITY_ADMIN_DISPLAY_NAME_INVALID");
  if (email !== null && email !== undefined && email !== "" && !mail) throw fail("SECURITY_ADMIN_EMAIL_INVALID");
  if (!identifier || /[\u0000-\u001f\u007f]/.test(identifier)) throw fail("SECURITY_ADMIN_LOGIN_IDENTIFIER_INVALID");
  if (typeof passwordHash !== "string" || !passwordHash.startsWith("$argon2id$") || passwordHash.length > 512) {
    throw fail("SECURITY_ADMIN_PASSWORD_HASH_INVALID");
  }
  if (typeof requestId !== "string" || !uuidPattern.test(requestId)) throw fail("SECURITY_ADMIN_REQUEST_ID_INVALID");
  if (typeof ownerRole !== "string" || !/^[a-z_][a-z0-9_]{0,62}$/.test(ownerRole)) {
    throw fail("SECURITY_ADMIN_SCHEMA_OWNER_ROLE_REQUIRED");
  }

  const staffId = randomUUID();
  const authSubject = "elrazi-local:" + randomUUID();
  const normalizedIdentifier = identifier.toLowerCase();
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN");
    inTransaction = true;
    await client.query(`SET LOCAL ROLE "${ownerRole}"`);
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["elrazi-e-exam-initial-security-administrator-v1"]
    );

    const consumed = await client.query(
      "SELECT singleton FROM security_bootstrap_state WHERE singleton = true FOR UPDATE"
    );
    if (consumed.rows?.length) throw fail("SECURITY_ADMIN_BOOTSTRAP_ALREADY_CONSUMED");

    const existingPrivilegedAssignment = await client.query(`
      SELECT 1
      FROM staff_role_assignments assignment
      JOIN roles role ON role.id = assignment.role_id
      JOIN role_permissions mapping ON mapping.role_id = role.id
      JOIN permissions permission ON permission.id = mapping.permission_id
      WHERE permission.code = 'security.admin' AND assignment.revoked_at IS NULL
      LIMIT 1
    `);
    if (existingPrivilegedAssignment.rows?.length) throw fail("SECURITY_ADMIN_ASSIGNMENT_ALREADY_EXISTS");

    const roleResult = await client.query(`
      SELECT role.id,
        ARRAY(
          SELECT permission.code
          FROM role_permissions mapping
          JOIN permissions permission ON permission.id = mapping.permission_id
          WHERE mapping.role_id = role.id
          ORDER BY permission.code
        ) AS permission_codes,
        (SELECT COUNT(*)::integer FROM permissions) AS expected_permission_count
      FROM roles role
      WHERE role.code = $1
      FOR UPDATE
    `, [protectedRoleCode]);
    const role = roleResult.rows?.[0];
    if (!role) throw fail("SECURITY_ADMIN_ROLE_NOT_CONFIGURED");
    const permissions = Array.isArray(role.permission_codes) ? role.permission_codes : [];
    if (permissions.length !== Number(role.expected_permission_count) ||
        requiredPermissions.some((permission) => !permissions.includes(permission))) {
      throw fail("SECURITY_ADMIN_ROLE_PERMISSION_MAPPING_INCOMPLETE");
    }

    await client.query(`
      INSERT INTO staff_accounts (id, auth_subject, display_name, email, is_active, mfa_required)
      VALUES ($1, $2, $3, $4, true, true)
    `, [staffId, authSubject, name, mail]);

    const account = await client.query(`
      INSERT INTO identity_accounts (
        account_type, login_identifier, login_identifier_normalized, password_hash,
        staff_id, status, must_change_password, mfa_required, mfa_enabled
      )
      VALUES ('STAFF', $1, $2, $3, $4, 'ACTIVE', true, true, false)
      RETURNING id
    `, [identifier, normalizedIdentifier, passwordHash, staffId]);
    const accountId = account.rows?.[0]?.id;
    if (!accountId) throw fail("SECURITY_ADMIN_IDENTITY_CREATE_FAILED");

    await client.query(`
      INSERT INTO staff_role_assignments (staff_id, role_id, college_id, department_id)
      VALUES ($1, $2, NULL, NULL)
    `, [staffId, role.id]);

    await client.query(`
      INSERT INTO security_bootstrap_state (
        singleton, bootstrap_version, bootstrapped_staff_id,
        bootstrapped_identity_account_id, request_id
      )
      VALUES (true, 1, $1, $2, $3)
    `, [staffId, accountId, requestId]);

    const audit = await client.query(`
      INSERT INTO identity_audit_events (
        actor_account_id, target_account_id, event_code, outcome, request_id, metadata
      )
      VALUES (
        NULL, $1, 'INITIAL_SECURITY_ADMIN_BOOTSTRAPPED', 'SUCCESS', $2,
        jsonb_build_object('bootstrapVersion', 1, 'roleCode', $3::text, 'mfaEnrollmentRequired', true)
      )
    `, [accountId, requestId, protectedRoleCode]);
    if (audit.rowCount !== 1) throw fail("SECURITY_ADMIN_BOOTSTRAP_AUDIT_FAILED");

    await client.query("COMMIT");
    inTransaction = false;
    return Object.freeze({
      staffId,
      accountId,
      requestId,
      loginIdentifier: identifier,
      roleCode: protectedRoleCode,
      mfaEnrollmentRequired: true,
      passwordChangeRequired: true
    });
  } catch (error) {
    if (inTransaction) {
      try { await client.query("ROLLBACK"); } catch { /* preserve the original failure */ }
    }
    if (error?.code === "23505") throw fail("SECURITY_ADMIN_LOGIN_IDENTIFIER_EXISTS");
    throw error;
  } finally {
    client.release();
  }
}
