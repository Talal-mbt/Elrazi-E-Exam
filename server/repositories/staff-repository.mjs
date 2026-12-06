/** Scoped staff directory reads; sensitive authentication material is never selected. */
export function createStaffRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");

  return Object.freeze({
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
  });
}
