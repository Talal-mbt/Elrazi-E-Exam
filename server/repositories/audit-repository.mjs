/** Read-only audit access. Only events targeting staff inside the caller's active scope are returned. */
export function createAuditRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return Object.freeze({
    async listScopedEvents({ staffId, scopes, eventCode = "", outcome = null, limit = 25, offset = 0 }) {
      if (typeof staffId !== "string" || !staffId || !Array.isArray(scopes) || scopes.length === 0 ||
          typeof eventCode !== "string" || eventCode.length > 80 ||
          (outcome !== null && !["SUCCESS", "DENIED", "FAILURE"].includes(outcome)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) throw new TypeError("Invalid scoped audit query.");
      const result = await pool.query(`
        WITH visible_events AS (
          SELECT e.id, e.event_code, e.outcome, e.request_id, e.created_at,
            actor_staff.display_name AS actor_display_name,
            target_staff.display_name AS target_display_name
          FROM identity_audit_events e
          LEFT JOIN identity_accounts actor_account ON actor_account.id = e.actor_account_id
          LEFT JOIN staff_accounts actor_staff ON actor_staff.id = actor_account.staff_id
          JOIN identity_accounts target_account ON target_account.id = e.target_account_id
          JOIN staff_accounts target_staff ON target_staff.id = target_account.staff_id
          WHERE target_account.account_type = 'STAFF'
            AND EXISTS (
              SELECT 1 FROM staff_role_assignments target_scope
              WHERE target_scope.staff_id = target_account.staff_id AND target_scope.revoked_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS caller_scope(college_id uuid, department_id uuid)
                  WHERE
                    (caller_scope.college_id IS NULL AND caller_scope.department_id IS NULL)
                    OR (caller_scope.department_id IS NOT NULL AND target_scope.department_id = caller_scope.department_id
                      AND (caller_scope.college_id IS NULL OR target_scope.college_id = caller_scope.college_id))
                    OR (caller_scope.department_id IS NULL AND caller_scope.college_id IS NOT NULL
                      AND target_scope.college_id = caller_scope.college_id)
                )
            )
            AND ($2 = '' OR e.event_code ILIKE '%' || $2 || '%')
            AND ($3::text IS NULL OR e.outcome = $3)
        )
        SELECT *, count(*) OVER()::integer AS total_count FROM visible_events
        ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5
      `, [JSON.stringify(scopes), eventCode, outcome, limit, offset]);
      const total = result.rows?.[0]?.total_count ?? 0;
      return {
        items: (result.rows ?? []).map(row => ({
          id: row.id, eventCode: row.event_code, outcome: row.outcome, requestId: row.request_id,
          createdAt: row.created_at, actorDisplayName: row.actor_display_name,
          targetDisplayName: row.target_display_name
        })),
        hasMore: offset + (result.rows?.length ?? 0) < total
      };
    }
  });
}
