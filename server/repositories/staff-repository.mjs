/** Scoped staff directory reads; sensitive authentication material is never selected. */
export function createStaffRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");

  return Object.freeze({
    async getScopedStaffDetail({ staffId, targetStaffId, scopes }) {
      if (typeof staffId !== "string" || !staffId ||
          typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          !Array.isArray(scopes) || scopes.length === 0) throw new TypeError("Invalid scoped staff detail query.");
      const result = await pool.query(`
        SELECT st.id AS staff_id, st.display_name, st.email, st.is_active,
          ia.id IS NOT NULL AS has_identity_account, ia.status AS account_status, ia.mfa_enabled,
          COALESCE(jsonb_agg(jsonb_build_object(
            'assignmentId', sra.id, 'roleCode', r.code, 'collegeId', sra.college_id, 'departmentId', sra.department_id,
            'permissions', COALESCE((
              SELECT jsonb_agg(p.code ORDER BY p.code)
              FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = r.id
            ), '[]'::jsonb)
          ) ORDER BY r.code) FILTER (WHERE sra.id IS NOT NULL), '[]'::jsonb) AS assignments
        FROM staff_accounts st
        LEFT JOIN identity_accounts ia ON ia.staff_id = st.id AND ia.account_type = 'STAFF'
        LEFT JOIN staff_role_assignments sra ON sra.staff_id = st.id AND sra.revoked_at IS NULL
          AND EXISTS (
            SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS caller_scope(college_id uuid, department_id uuid)
            WHERE
              (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
              OR (caller_scope.department_id IS NOT NULL AND sra.department_id = caller_scope.department_id
                AND (caller_scope.college_id IS NULL OR sra.college_id = caller_scope.college_id))
              OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                AND sra.college_id = caller_scope.college_id)
          )
        LEFT JOIN roles r ON r.id = sra.role_id
        WHERE st.id = $1 AND EXISTS (
          SELECT 1 FROM staff_role_assignments target_scope
          WHERE target_scope.staff_id = st.id AND target_scope.revoked_at IS NULL
            AND EXISTS (
              SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS caller_scope(college_id uuid, department_id uuid)
              WHERE
                (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
                OR (caller_scope.department_id IS NOT NULL AND target_scope.department_id = caller_scope.department_id
                  AND (caller_scope.college_id IS NULL OR target_scope.college_id = caller_scope.college_id))
                OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                  AND target_scope.college_id = caller_scope.college_id)
            )
        )
        AND EXISTS (
          SELECT 1 FROM staff_role_assignments visible_assignment
          WHERE visible_assignment.staff_id = st.id AND visible_assignment.revoked_at IS NULL
            AND EXISTS (
              SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS caller_scope(college_id uuid, department_id uuid)
              WHERE
                (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
                OR (caller_scope.department_id IS NOT NULL AND visible_assignment.department_id = caller_scope.department_id
                  AND (caller_scope.college_id IS NULL OR visible_assignment.college_id = caller_scope.college_id))
                OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                  AND visible_assignment.college_id = caller_scope.college_id)
            )
        )
        GROUP BY st.id, ia.id, ia.status, ia.mfa_enabled
        LIMIT 1
      `, [targetStaffId, JSON.stringify(scopes)]);
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        staffId: row.staff_id, displayName: row.display_name, email: row.email,
        isActive: row.is_active === true, hasIdentityAccount: row.has_identity_account === true,
        accountStatus: row.account_status ?? "INVITED",
        mfaEnabled: row.mfa_enabled === true, assignments: row.assignments ?? []
      };
    },

    async listScopedStaff({ scopes, search = "", status = null, limit = 25, offset = 0 }) {
      if (!Array.isArray(scopes) || scopes.length === 0 ||
          typeof search !== "string" || search.length > 120 ||
          (status !== null && !["ACTIVE", "INVITED", "LOCKED", "DISABLED"].includes(status)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw new TypeError("Invalid scoped staff directory query.");
      }
      const result = await pool.query(`
        WITH visible_staff AS (
          SELECT st.id AS staff_id, st.display_name, st.email, st.is_active,
            ia.status AS account_status, ia.mfa_enabled,
            COALESCE((
              SELECT jsonb_agg(DISTINCT r.code ORDER BY r.code)
              FROM staff_role_assignments target
              JOIN roles r ON r.id = target.role_id
              WHERE target.staff_id = st.id AND target.revoked_at IS NULL
                AND EXISTS (
                  SELECT 1
                  FROM jsonb_to_recordset($1::jsonb) AS caller_scope(college_id uuid, department_id uuid)
                  WHERE
                    (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
                    OR (caller_scope.department_id IS NOT NULL
                        AND target.department_id = caller_scope.department_id
                        AND (caller_scope.college_id IS NULL OR target.college_id = caller_scope.college_id))
                    OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                        AND target.college_id = caller_scope.college_id)
                )
            ), '[]'::jsonb) AS roles
          FROM staff_accounts st
          LEFT JOIN identity_accounts ia ON ia.staff_id = st.id AND ia.account_type = 'STAFF'
          WHERE EXISTS (
            SELECT 1
            FROM staff_role_assignments target_scope
            WHERE target_scope.staff_id = st.id AND target_scope.revoked_at IS NULL
              AND EXISTS (
                SELECT 1
                FROM jsonb_to_recordset($1::jsonb) AS caller_scope(college_id uuid, department_id uuid)
                WHERE
                  (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
                  OR (caller_scope.department_id IS NOT NULL
                      AND target_scope.department_id = caller_scope.department_id
                      AND (caller_scope.college_id IS NULL OR target_scope.college_id = caller_scope.college_id))
                  OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                      AND target_scope.college_id = caller_scope.college_id)
              )
          )
          AND ($2 = '' OR st.display_name ILIKE '%' || $2 || '%' OR COALESCE(st.email, '') ILIKE '%' || $2 || '%')
          AND ($3::text IS NULL OR
            CASE WHEN ia.id IS NULL THEN 'INVITED'
              WHEN ia.status = 'ACTIVE' AND st.is_active THEN 'ACTIVE'
              WHEN ia.status = 'DISABLED' OR NOT st.is_active THEN 'DISABLED'
              WHEN ia.status = 'LOCKED' THEN 'LOCKED'
              ELSE 'INVITED' END = $3)
        )
        SELECT staff_id, display_name, email, is_active, account_status, mfa_enabled, roles,
          count(*) OVER()::integer AS total_count
        FROM visible_staff
        ORDER BY display_name ASC, staff_id ASC
        LIMIT $4 OFFSET $5
      `, [JSON.stringify(scopes), search, status, limit, offset]);
      const total = result.rows?.[0]?.total_count ?? 0;
      return {
        items: (result.rows ?? []).map((row) => ({
          staffId: row.staff_id,
          displayName: row.display_name,
          email: row.email,
          isActive: row.is_active === true,
          accountStatus: row.account_status ?? "INVITED",
          mfaEnabled: row.mfa_enabled === true,
          roles: row.roles ?? []
        })),
        hasMore: offset + (result.rows?.length ?? 0) < total
      };
    },


    async getRolePermissions(roleCode) {
      if (typeof roleCode !== "string" || !/^[A-Z][A-Z0-9_]{1,79}$/.test(roleCode)) throw new TypeError("Invalid staff role code.");
      const result = await pool.query(`
        SELECT r.code AS role_code,
          COALESCE(jsonb_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '[]'::jsonb) AS permissions
        FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id
        WHERE r.code = $1 GROUP BY r.id, r.code LIMIT 1
      `, [roleCode]);
      const row = result.rows?.[0];
      return row ? { roleCode: row.role_code, permissions: row.permissions ?? [] } : null;
    },

    /** Must run inside the authenticated request transaction. */
    async assignScopedRole({ actorStaffId, targetStaffId, roleCode, collegeId = null, departmentId = null, actorPermissions, requestId = null }) {
      if (typeof actorStaffId !== "string" || typeof targetStaffId !== "string" || actorStaffId === targetStaffId ||
          !/^[0-9a-f-]{36}$/i.test(targetStaffId) || typeof roleCode !== "string" ||
          !/^[A-Z][A-Z0-9_]{1,79}$/.test(roleCode) ||
          (collegeId !== null && !/^[0-9a-f-]{36}$/i.test(collegeId)) ||
          (departmentId !== null && !/^[0-9a-f-]{36}$/i.test(departmentId)) ||
          !Array.isArray(actorPermissions) || (requestId !== null && typeof requestId !== "string")) {
        throw new TypeError("Invalid staff role assignment.");
      }
      const target = await pool.query(`
        SELECT st.id AS staff_id, ia.id AS account_id
        FROM staff_accounts st JOIN identity_accounts ia ON ia.staff_id = st.id AND ia.account_type = 'STAFF'
        WHERE st.id = $1 AND st.is_active = true AND ia.status IN ('ACTIVE','INVITED')
        FOR UPDATE OF st, ia
      `, [targetStaffId]);
      const targetRow = target.rows?.[0];
      if (!targetRow) throw Object.assign(new Error("STAFF_ACCOUNT_NOT_ASSIGNABLE"), { code: "STAFF_ACCOUNT_NOT_ASSIGNABLE" });

      if (collegeId !== null) {
        const college = await pool.query("SELECT id FROM colleges WHERE id = $1 AND is_active = true", [collegeId]);
        if (!college.rows?.length) throw Object.assign(new Error("STAFF_SCOPE_NOT_FOUND"), { code: "STAFF_SCOPE_NOT_FOUND" });
      }
      if (departmentId !== null) {
        if (collegeId === null) throw Object.assign(new Error("INVALID_STAFF_SCOPE"), { code: "INVALID_STAFF_SCOPE" });
        const department = await pool.query("SELECT id FROM departments WHERE id = $1 AND college_id = $2 AND is_active = true", [departmentId, collegeId]);
        if (!department.rows?.length) throw Object.assign(new Error("STAFF_SCOPE_NOT_FOUND"), { code: "STAFF_SCOPE_NOT_FOUND" });
      }

      const role = await pool.query(`
        SELECT r.id FROM roles r
        WHERE r.code = $1
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
            WHERE rp.role_id = r.id AND NOT (p.code = ANY($2::text[]))
          )
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
            WHERE rp.role_id = r.id AND p.code = ANY($3::text[])
          )
        FOR UPDATE OF r
      `, [roleCode, actorPermissions, ["security.admin", "staff.manage", "staff.roles.manage"]]);
      const roleId = role.rows?.[0]?.id;
      if (!roleId) throw Object.assign(new Error("STAFF_ROLE_NOT_ASSIGNABLE"), { code: "STAFF_ROLE_NOT_ASSIGNABLE" });

      const duplicate = await pool.query(`
        SELECT id FROM staff_role_assignments WHERE staff_id = $1 AND role_id = $2
          AND college_id IS NOT DISTINCT FROM $3::uuid
          AND department_id IS NOT DISTINCT FROM $4::uuid AND revoked_at IS NULL LIMIT 1
      `, [targetStaffId, roleId, collegeId, departmentId]);
      if (duplicate.rows?.length) throw Object.assign(new Error("STAFF_ROLE_ALREADY_ASSIGNED"), { code: "STAFF_ROLE_ALREADY_ASSIGNED" });

      const inserted = await pool.query(`
        INSERT INTO staff_role_assignments (staff_id, role_id, college_id, department_id)
        VALUES ($1, $2, $3, $4) RETURNING id
      `, [targetStaffId, roleId, collegeId, departmentId]);
      const assignmentId = inserted.rows?.[0]?.id;
      const audit = await pool.query(`
        INSERT INTO identity_audit_events
          (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
        SELECT actor.id, target.id, 'STAFF_ROLE_ASSIGNED', 'SUCCESS', $3,
          jsonb_build_object('assignmentId', $4::uuid, 'roleCode', $5::text, 'collegeId', $6::uuid, 'departmentId', $7::uuid)
        FROM identity_accounts actor JOIN identity_accounts target ON target.id = $2
        WHERE actor.account_type = 'STAFF' AND actor.staff_id = $1 AND actor.status = 'ACTIVE'
          AND target.account_type = 'STAFF'
      `, [actorStaffId, targetRow.account_id, requestId, assignmentId, roleCode, collegeId, departmentId]);
      if (audit.rowCount !== 1) throw Object.assign(new Error("STAFF_ROLE_AUDIT_FAILED"), { code: "STAFF_ROLE_AUDIT_FAILED" });
      return { assignmentId, roleCode, collegeId, departmentId };
    },

    async getScopedRoleAssignment({ targetStaffId, assignmentId }) {
      if (typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          typeof assignmentId !== "string" || !/^[0-9a-f-]{36}$/i.test(assignmentId)) throw new TypeError("Invalid staff role assignment identifier.");
      const result = await pool.query(`
        SELECT sra.id AS assignment_id, r.code AS role_code, sra.college_id, sra.department_id,
          COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), ARRAY[]::text[]) AS permissions
        FROM staff_role_assignments sra JOIN roles r ON r.id = sra.role_id
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id
        WHERE sra.id = $1 AND sra.staff_id = $2 AND sra.revoked_at IS NULL
        GROUP BY sra.id, r.code, sra.college_id, sra.department_id LIMIT 1
      `, [assignmentId, targetStaffId]);
      const row = result.rows?.[0];
      return row ? { assignmentId: row.assignment_id, roleCode: row.role_code, collegeId: row.college_id,
        departmentId: row.department_id, permissions: row.permissions ?? [] } : null;
    },

    /** Role changes and their audit records share one request transaction. */
    async revokeScopedRole({ actorStaffId, targetStaffId, assignmentId, actorPermissions, requestId = null }) {
      if (typeof actorStaffId !== "string" || typeof targetStaffId !== "string" || actorStaffId === targetStaffId ||
          !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          typeof assignmentId !== "string" || !/^[0-9a-f-]{36}$/i.test(assignmentId) ||
          !(Array.isArray(actorPermissions)) || (requestId !== null && typeof requestId !== "string")) throw new TypeError("Invalid staff role revocation.");
      const locked = await pool.query(`
        SELECT st.id AS staff_id, ia.id AS account_id, sra.id AS assignment_id, r.code AS role_code,
          sra.college_id, sra.department_id,
          ARRAY(SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id ORDER BY p.code) AS permissions
        FROM staff_accounts st
        JOIN identity_accounts ia ON ia.staff_id = st.id AND ia.account_type = 'STAFF'
        JOIN staff_role_assignments sra ON sra.staff_id = st.id AND sra.id = $2 AND sra.revoked_at IS NULL
        JOIN roles r ON r.id = sra.role_id
        WHERE st.id = $1 AND st.is_active = true AND ia.status IN ('ACTIVE','INVITED')
        FOR UPDATE OF st, ia, sra, r
      `, [targetStaffId, assignmentId]);
      const row = locked.rows?.[0];
      if (!row) throw Object.assign(new Error("STAFF_ROLE_ASSIGNMENT_NOT_FOUND"), { code: "STAFF_ROLE_ASSIGNMENT_NOT_FOUND" });
      if ((row.permissions ?? []).some((permission) => ["security.admin", "staff.manage", "staff.roles.manage"].includes(permission))) {
        throw Object.assign(new Error("PROTECTED_STAFF_ROLE"), { code: "PROTECTED_STAFF_ROLE" });
      }
      if ((row.permissions ?? []).some((permission) => !actorPermissions.includes(permission))) {
        throw Object.assign(new Error("STAFF_ROLE_NOT_ASSIGNABLE"), { code: "STAFF_ROLE_NOT_ASSIGNABLE" });
      }
      const revoked = await pool.query(`
        UPDATE staff_role_assignments SET revoked_at = now()
        WHERE id = $1 AND staff_id = $2 AND revoked_at IS NULL RETURNING id
      `, [assignmentId, targetStaffId]);
      if (revoked.rowCount !== 1) throw Object.assign(new Error("STAFF_ROLE_ASSIGNMENT_NOT_FOUND"), { code: "STAFF_ROLE_ASSIGNMENT_NOT_FOUND" });
      const audit = await pool.query(`
        INSERT INTO identity_audit_events
          (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
        SELECT actor.id, target.id, 'STAFF_ROLE_REVOKED', 'SUCCESS', $3,
          jsonb_build_object('assignmentId', $4::uuid, 'roleCode', $5::text, 'collegeId', $6::uuid, 'departmentId', $7::uuid)
        FROM identity_accounts actor JOIN identity_accounts target ON target.id = $2
        WHERE actor.account_type = 'STAFF' AND actor.staff_id = $1 AND actor.status = 'ACTIVE'
          AND target.account_type = 'STAFF'
      `, [actorStaffId, row.account_id, requestId, assignmentId, row.role_code, row.college_id, row.department_id]);
      if (audit.rowCount !== 1) throw Object.assign(new Error("STAFF_ROLE_AUDIT_FAILED"), { code: "STAFF_ROLE_AUDIT_FAILED" });
      return { assignmentId, roleCode: row.role_code, revoked: true };
    },


    /** Create a staff login without granting any role; caller must provide request transaction. */
    async createStaffIdentityInvite({ actorStaffId, targetStaffId, loginIdentifier, passwordHash, requestId = null }) {
      if (typeof actorStaffId !== "string" || typeof targetStaffId !== "string" || actorStaffId === targetStaffId ||
          !/^[0-9a-f-]{36}$/i.test(targetStaffId) || typeof loginIdentifier !== "string" ||
          !loginIdentifier.trim() || loginIdentifier.length > 128 ||
          typeof passwordHash !== "string" || !passwordHash.startsWith("$argon2id$") ||
          (requestId !== null && typeof requestId !== "string")) {
        throw new TypeError("Invalid staff identity invitation.");
      }
      const target = await pool.query(`
        SELECT id FROM staff_accounts WHERE id = $1 AND is_active = true FOR UPDATE
      `, [targetStaffId]);
      if (target.rowCount !== 1) throw Object.assign(new Error("STAFF_RECORD_NOT_FOUND"), { code: "STAFF_RECORD_NOT_FOUND" });

      const inserted = await pool.query(`
        INSERT INTO identity_accounts (
          account_type, login_identifier, login_identifier_normalized, password_hash,
          staff_id, status, must_change_password, mfa_required, mfa_enabled
        )
        SELECT 'STAFF', $2, lower(btrim($2)), $3, st.id, 'ACTIVE', true, true, false
        FROM staff_accounts st
        WHERE st.id = $1 AND st.is_active = true
          AND NOT EXISTS (
            SELECT 1 FROM identity_accounts existing
            WHERE existing.staff_id = st.id AND existing.account_type = 'STAFF'
          )
        ON CONFLICT DO NOTHING
        RETURNING id
      `, [targetStaffId, loginIdentifier.trim(), passwordHash]);
      const accountId = inserted.rows?.[0]?.id;
      if (!accountId) throw Object.assign(new Error("STAFF_ACCOUNT_ALREADY_EXISTS_OR_LOGIN_TAKEN"), { code: "STAFF_ACCOUNT_ALREADY_EXISTS_OR_LOGIN_TAKEN" });

      const audit = await pool.query(`
        INSERT INTO identity_audit_events
          (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
        SELECT actor.id, target.id, 'STAFF_IDENTITY_INVITED', 'SUCCESS', $3,
          jsonb_build_object('passwordChangeRequired', true, 'mfaEnrollmentRequired', true)
        FROM identity_accounts actor
        JOIN identity_accounts target ON target.id = $2
        WHERE actor.account_type = 'STAFF' AND actor.staff_id = $1 AND actor.status = 'ACTIVE'
      `, [actorStaffId, accountId, requestId, loginIdentifier.trim()]);
      if (audit.rowCount !== 1) throw Object.assign(new Error("STAFF_ACCOUNT_AUDIT_FAILED"), { code: "STAFF_ACCOUNT_AUDIT_FAILED" });
      return { staffId: targetStaffId, accountId, loginIdentifier: loginIdentifier.trim(), status: "ACTIVE" };
    },

    /**
     * Must run inside the authenticated request transaction. The transaction advisory lock
     * serializes concurrent security-account changes and last-administrator checks.
     */
    async updateStaffIdentityAccess({ actorStaffId, targetStaffId, action, requestId = null }) {
      if (typeof actorStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(actorStaffId) ||
          typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          !["ENABLE", "DISABLE"].includes(action) ||
          (requestId !== null && (typeof requestId !== "string" || requestId.length > 128))) {
        throw new TypeError("Invalid staff account access command.");
      }
      if (action === "DISABLE" && actorStaffId === targetStaffId) {
        throw Object.assign(new Error("SELF_STAFF_ACCOUNT_DISABLE_NOT_ALLOWED"), { code: "SELF_STAFF_ACCOUNT_DISABLE_NOT_ALLOWED" });
      }
      await pool.query("SELECT pg_advisory_xact_lock($1::integer, $2::integer)", [1784621123, 29029]);
      const locked = await pool.query(`
        SELECT st.id AS staff_id, ia.id AS account_id, ia.status AS account_status,
          ia.mfa_enabled, ia.locked_until,
          EXISTS (
            SELECT 1 FROM staff_role_assignments sra
            JOIN roles r ON r.id = sra.role_id
            JOIN role_permissions rp ON rp.role_id = r.id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE sra.staff_id = st.id AND sra.revoked_at IS NULL
              AND sra.college_id IS NULL AND sra.department_id IS NULL
              AND p.code = 'security.admin'
          ) AS has_global_security_admin
        FROM staff_accounts st
        JOIN identity_accounts ia ON ia.staff_id = st.id AND ia.account_type = 'STAFF'
        WHERE st.id = $1 AND st.is_active = true
        FOR UPDATE OF st, ia
      `, [targetStaffId]);
      const account = locked.rows?.[0];
      if (!account) throw Object.assign(new Error("STAFF_ACCOUNT_NOT_FOUND"), { code: "STAFF_ACCOUNT_NOT_FOUND" });

      if (action === "ENABLE") {
        if (account.account_status !== "DISABLED") throw Object.assign(new Error("STAFF_ACCOUNT_NOT_DISABLED"), { code: "STAFF_ACCOUNT_NOT_DISABLED" });
        const updated = await pool.query(`
          UPDATE identity_accounts
          SET status = 'ACTIVE', failed_login_count = 0, locked_until = NULL, updated_at = now()
          WHERE id = $1 AND account_type = 'STAFF' AND status = 'DISABLED'
          RETURNING id
        `, [account.account_id]);
        if (updated.rowCount !== 1) throw Object.assign(new Error("STAFF_ACCOUNT_NOT_DISABLED"), { code: "STAFF_ACCOUNT_NOT_DISABLED" });
        const audit = await pool.query(`
          INSERT INTO identity_audit_events
            (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
          SELECT actor.id, target.id, 'STAFF_ACCOUNT_ENABLED', 'SUCCESS', $3,
            jsonb_build_object('previousStatus', 'DISABLED', 'newStatus', 'ACTIVE', 'sessionsRestored', 0)
          FROM identity_accounts actor JOIN identity_accounts target ON target.id = $2
          WHERE actor.account_type = 'STAFF' AND actor.staff_id = $1
            AND actor.status = 'ACTIVE' AND actor.mfa_enabled = true AND target.account_type = 'STAFF'
        `, [actorStaffId, account.account_id, requestId]);
        if (audit.rowCount !== 1) throw Object.assign(new Error("STAFF_ACCOUNT_AUDIT_FAILED"), { code: "STAFF_ACCOUNT_AUDIT_FAILED" });
        return { staffId: targetStaffId, accountId: account.account_id, status: "ACTIVE", sessionsRevoked: 0 };
      }

      if (account.account_status === "DISABLED") throw Object.assign(new Error("STAFF_ACCOUNT_ALREADY_DISABLED"), { code: "STAFF_ACCOUNT_ALREADY_DISABLED" });
      const lockUntil = account.locked_until ? new Date(account.locked_until).getTime() : 0;
      if (account.has_global_security_admin === true && account.account_status === "ACTIVE" &&
          account.mfa_enabled === true && (!lockUntil || lockUntil <= Date.now())) {
        const admins = await pool.query(`
          SELECT count(DISTINCT ia.id)::integer AS active_security_admins
          FROM identity_accounts ia
          JOIN staff_accounts st ON st.id = ia.staff_id
          JOIN staff_role_assignments sra ON sra.staff_id = st.id AND sra.revoked_at IS NULL
            AND sra.college_id IS NULL AND sra.department_id IS NULL
          JOIN roles r ON r.id = sra.role_id
          JOIN role_permissions rp ON rp.role_id = r.id
          JOIN permissions p ON p.id = rp.permission_id AND p.code = 'security.admin'
          WHERE ia.account_type = 'STAFF' AND ia.status = 'ACTIVE' AND ia.mfa_enabled = true
            AND (ia.locked_until IS NULL OR ia.locked_until <= now()) AND st.is_active = true
        `);
        if (Number(admins.rows?.[0]?.active_security_admins ?? 0) <= 1) {
          throw Object.assign(new Error("LAST_SECURITY_ADMIN_CANNOT_BE_DISABLED"), { code: "LAST_SECURITY_ADMIN_CANNOT_BE_DISABLED" });
        }
      }

      const updated = await pool.query(`
        UPDATE identity_accounts SET status = 'DISABLED', updated_at = now()
        WHERE id = $1 AND account_type = 'STAFF' AND status <> 'DISABLED' RETURNING id
      `, [account.account_id]);
      if (updated.rowCount !== 1) throw Object.assign(new Error("STAFF_ACCOUNT_ALREADY_DISABLED"), { code: "STAFF_ACCOUNT_ALREADY_DISABLED" });
      const revoked = await pool.query(`
        UPDATE identity_sessions
        SET revoked_at = now(), revoke_reason = 'STAFF_ACCOUNT_DISABLED'
        WHERE account_id = $1 AND revoked_at IS NULL
        RETURNING id
      `, [account.account_id]);
      const sessionsRevoked = Number(revoked.rowCount ?? 0);
      const audit = await pool.query(`
        INSERT INTO identity_audit_events
          (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
        SELECT actor.id, target.id, 'STAFF_ACCOUNT_DISABLED', 'SUCCESS', $3,
          jsonb_build_object('previousStatus', $4::text, 'newStatus', 'DISABLED', 'sessionsRevoked', $5::integer)
        FROM identity_accounts actor JOIN identity_accounts target ON target.id = $2
        WHERE actor.account_type = 'STAFF' AND actor.staff_id = $1
          AND actor.status = 'ACTIVE' AND actor.mfa_enabled = true AND target.account_type = 'STAFF'
      `, [actorStaffId, account.account_id, requestId, account.account_status, sessionsRevoked]);
      if (audit.rowCount !== 1) throw Object.assign(new Error("STAFF_ACCOUNT_AUDIT_FAILED"), { code: "STAFF_ACCOUNT_AUDIT_FAILED" });
      return { staffId: targetStaffId, accountId: account.account_id, status: "DISABLED", sessionsRevoked };
    },

    /** Role catalog is metadata only; grant operations are deliberately separate. */
    async listRoleCatalog() {
      const result = await pool.query(`
        SELECT r.code, r.name, r.description,
          COALESCE(jsonb_agg(p.code ORDER BY p.code)
            FILTER (WHERE p.code IS NOT NULL), '[]'::jsonb) AS permissions
        FROM roles r
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id
        GROUP BY r.id, r.code, r.name, r.description
        ORDER BY r.code ASC
      `);
      return (result.rows ?? []).map((row) => ({
        roleCode: row.code, name: row.name, description: row.description,
        permissions: Array.isArray(row.permissions) ? row.permissions : []
      }));
    }
  });
}
