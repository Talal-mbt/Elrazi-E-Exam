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
          ia.status AS account_status, ia.mfa_enabled,
          COALESCE(jsonb_agg(jsonb_build_object(
            'roleCode', r.code, 'collegeId', sra.college_id, 'departmentId', sra.department_id,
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
        GROUP BY st.id, ia.status, ia.mfa_enabled
        LIMIT 1
      `, [targetStaffId, JSON.stringify(scopes)]);
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        staffId: row.staff_id, displayName: row.display_name, email: row.email,
        isActive: row.is_active === true, accountStatus: row.account_status ?? "INVITED",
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
    }
    ,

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
