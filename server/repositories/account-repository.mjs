/** Resolve an external identity to a locally active student or staff principal. */
export function createAccountRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return {
    async resolvePrincipal({ subject, issuer }) {
      if (!subject || !issuer) throw new TypeError("subject and issuer are required.");
      const student = await pool.query(`
        SELECT s.id AS student_id, s.student_number
        FROM student_accounts sa
        JOIN students s ON s.id = sa.student_id
        WHERE sa.auth_subject = $1 AND sa.issuer = $2
          AND sa.is_active = true AND s.academic_status <> 'WITHDRAWN'
        LIMIT 1
      `, [subject, issuer]);
      if (student.rows?.[0]) {
        return { type: "STUDENT", studentId: student.rows[0].student_id, studentNumber: student.rows[0].student_number };
      }
      const staff = await pool.query(`
        SELECT st.id AS staff_id, st.display_name, st.mfa_required,
          COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
            'roleCode', r.code, 'collegeId', sra.college_id, 'departmentId', sra.department_id, 'isActive', true,
            'permissions', COALESCE((
              SELECT jsonb_agg(p.code)
              FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = r.id
            ), '[]'::jsonb)
          )) FILTER (WHERE sra.id IS NOT NULL), '[]'::jsonb) AS assignments
        FROM staff_accounts st
        LEFT JOIN staff_role_assignments sra ON sra.staff_id = st.id AND sra.revoked_at IS NULL
        LEFT JOIN roles r ON r.id = sra.role_id
        WHERE st.auth_subject = $1 AND st.auth_issuer = $2 AND st.is_active = true
        GROUP BY st.id, st.display_name
        LIMIT 1
      `, [subject, issuer]);
      const row = staff.rows?.[0];
      if (!row) return null;
      return { type: "STAFF", staffId: row.staff_id, displayName: row.display_name, mfaRequired: row.mfa_required !== false, assignments: row.assignments ?? [] };
    }
  };
}
