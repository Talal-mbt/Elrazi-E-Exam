import { identityActionForStatus, validateIdentityDecision } from "../domain/identity-workflow.mjs";

/**
 * Persist a reviewed identity-case transition atomically.
 * Authorization for identity.case.review must be checked by the caller.
 */
export function createIdentityRepository(pool) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool with connect() is required.");

  return {
    async listReviewQueue({ staffId, limit = 25, offset = 0 }) {
      if (typeof staffId !== "string" || !staffId || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw new TypeError("Invalid identity review queue query.");
      }
      const result = await pool.query(`
        SELECT ic.id AS case_id,
          COALESCE(s.student_number, ic.submitted_student_number) AS student_number,
          ic.status, ic.submitted_at,
          d.college_id, d.id AS department_id
        FROM identity_enrollment_cases ic
        LEFT JOIN students s ON s.id = ic.student_id
          OR (ic.student_id IS NULL AND s.student_number = ic.submitted_student_number)
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE ic.status IN ('PENDING','IN_REVIEW','NEEDS_RESUBMISSION')
          AND EXISTS (
            SELECT 1
            FROM staff_role_assignments sra
            JOIN role_permissions rp ON rp.role_id = sra.role_id
            JOIN permissions perm ON perm.id = rp.permission_id
            WHERE sra.staff_id = $1
              AND sra.revoked_at IS NULL
              AND perm.code = 'identity.case.review'
              AND (
                (sra.college_id IS NULL AND sra.department_id IS NULL)
                OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                    AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
                OR (sra.department_id IS NULL AND sra.college_id = d.college_id)
              )
          )
        ORDER BY ic.submitted_at ASC, ic.id ASC
        LIMIT $2 OFFSET $3
      `, [staffId, limit + 1, offset]);
      const rows = result.rows ?? [];
      return {
        items: rows.slice(0, limit).map(({ case_id, student_number, status, submitted_at, college_id, department_id }) => ({
          caseId: case_id,
          studentNumber: student_number ?? null,
          status,
          submittedAt: submitted_at,
          collegeId: college_id ?? null,
          departmentId: department_id ?? null
        })),
        limit,
        offset,
        hasMore: rows.length > limit
      };
    },

    async getCaseScope({ caseId }) {
      const result = await pool.query(`
        SELECT d.college_id, d.id AS department_id
        FROM identity_enrollment_cases ic
        LEFT JOIN students s ON s.id = ic.student_id
          OR (ic.student_id IS NULL AND s.student_number = ic.submitted_student_number)
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE ic.id = $1
        LIMIT 1
      `, [caseId]);
      return result.rows?.[0] ?? null;
    },

    async decideCase({ caseId, expectedStatus, nextStatus, reviewerId, studentId = null, reason = "" }) {
      if (!caseId || !expectedStatus) throw new TypeError("caseId and expectedStatus are required.");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const current = await client.query(
          "SELECT ic.id, COALESCE(ic.student_id, s.id) AS student_id, ic.status
          FROM identity_enrollment_cases ic
          LEFT JOIN students s ON ic.student_id IS NULL AND s.student_number = ic.submitted_student_number
          WHERE ic.id = $1 FOR UPDATE OF ic",
          [caseId]
        );
        if (!current.rows?.length) {
          const error = new Error("IDENTITY_CASE_NOT_FOUND");
          error.code = "IDENTITY_CASE_NOT_FOUND";
          throw error;
        }
        const row = current.rows[0];
        if (row.status !== expectedStatus) {
          const error = new Error("IDENTITY_CASE_STATE_CONFLICT");
          error.code = "IDENTITY_CASE_STATE_CONFLICT";
          throw error;
        }
        const linkedStudentId = studentId ?? row.student_id;
        const validation = validateIdentityDecision({
          currentStatus: row.status, nextStatus, reviewerId, studentId: linkedStudentId, reason
        });
        if (!validation.valid) {
          const error = new Error(validation.code);
          error.code = validation.code;
          throw error;
        }

        const updated = await client.query(`
          UPDATE identity_enrollment_cases
          SET status = $2,
              student_id = COALESCE($3, student_id),
              reviewed_at = CASE WHEN $2 IN ('APPROVED','REJECTED','NEEDS_RESUBMISSION') THEN now() ELSE reviewed_at END,
              reviewed_by = $4,
              decision_reason = NULLIF($5, ''),
              evidence_deletion_status = CASE WHEN $2 = 'APPROVED' THEN 'QUEUED' ELSE evidence_deletion_status END
          WHERE id = $1 AND status = $6
          RETURNING id, student_id, status, evidence_deletion_status
        `, [caseId, nextStatus, linkedStudentId, reviewerId, reason.trim(), expectedStatus]);

        if (nextStatus === "APPROVED") {
          await client.query(`
            UPDATE student_identity_profiles
            SET identity_verified_at = now(), identity_verified_by = $2, updated_at = now()
            WHERE student_id = $1
          `, [linkedStudentId, reviewerId]);
        }

        await client.query(`
          INSERT INTO identity_review_events
            (enrollment_case_id, reviewer_staff_id, action, reason, linked_student_id)
          VALUES ($1, $2, $3, NULLIF($4, ''), $5)
        `, [caseId, reviewerId, identityActionForStatus(nextStatus), reason.trim(), linkedStudentId]);

        await client.query("COMMIT");
        return updated.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
