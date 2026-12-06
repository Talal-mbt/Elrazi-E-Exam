/** PostgreSQL persistence for first-party local university identity. */
export function createIdentityAccountRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL-compatible pool is required.");

  const principalQuery = `
    SELECT ia.id, ia.account_type, ia.login_identifier, ia.password_hash, ia.status,
      ia.must_change_password, ia.failed_login_count, ia.locked_until, ia.mfa_enabled,
      ia.mfa_secret_ciphertext, ia.mfa_secret_nonce, ia.mfa_secret_key_version,
      ia.mfa_last_accepted_step, ia.mfa_recovery_hashes,
      ia.student_id, s.student_number, s.academic_status, ia.staff_id, st.display_name, st.is_active AS staff_is_active,
      COALESCE((
        SELECT jsonb_agg(DISTINCT jsonb_build_object(
          'roleCode', r.code,
          'isActive', true,
          'collegeId', sra.college_id,
          'departmentId', sra.department_id,
          'permissions', COALESCE((
            SELECT jsonb_agg(p.code)
            FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
            WHERE rp.role_id = r.id
          ), '[]'::jsonb)
        )) FILTER (WHERE sra.id IS NOT NULL)
        FROM staff_role_assignments sra
        JOIN roles r ON r.id = sra.role_id
        WHERE sra.staff_id = ia.staff_id AND sra.revoked_at IS NULL
      ), '[]'::jsonb) AS assignments
    FROM identity_accounts ia
    LEFT JOIN students s ON s.id = ia.student_id
    LEFT JOIN staff_accounts st ON st.id = ia.staff_id
  `;

  function principalFromRow(row) {
    if (row.account_type === "STUDENT") {
      return { type: "STUDENT", studentId: row.student_id, studentNumber: row.student_number };
    }
    return {
      type: "STAFF",
      staffId: row.staff_id,
      displayName: row.display_name,
      mfaRequired: true,
      assignments: row.assignments ?? []
    };
  }

  function accountFromRow(row) {
    return {
      id: row.id,
      accountType: row.account_type,
      loginIdentifier: row.login_identifier,
      passwordHash: row.password_hash,
      status: row.status,
      mustChangePassword: row.must_change_password,
      failedLoginCount: row.failed_login_count,
      lockedUntil: row.locked_until,
      mfaEnabled: row.mfa_enabled,
      mfaSecretCiphertext: row.mfa_secret_ciphertext,
      mfaSecretNonce: row.mfa_secret_nonce,
      mfaSecretKeyVersion: row.mfa_secret_key_version,
      mfaLastAcceptedStep: row.mfa_last_accepted_step === null ? null : Number(row.mfa_last_accepted_step),
      mfaRecoveryHashes: row.mfa_recovery_hashes ?? [],
      studentId: row.student_id,
      studentNumber: row.student_number,
      academicStatus: row.academic_status,
      staffActive: row.staff_is_active,
      staffId: row.staff_id,
      displayName: row.display_name,
      assignments: row.assignments ?? [],
      principal: principalFromRow(row)
    };
  }

  return Object.freeze({
    async findForAuthentication(normalizedIdentifier) {
      const result = await pool.query(`${principalQuery} WHERE ia.login_identifier_normalized = $1 LIMIT 1`, [normalizedIdentifier]);
      return result.rows?.[0] ? accountFromRow(result.rows[0]) : null;
    },

    async recordFailedLogin(accountId) {
      const result = await pool.query(`
        UPDATE identity_accounts
        SET failed_login_count = LEAST(failed_login_count + 1, 5),
            locked_until = CASE WHEN failed_login_count + 1 >= 5
              THEN GREATEST(COALESCE(locked_until, now()), now() + interval '15 minutes')
              ELSE locked_until END,
            updated_at = now()
        WHERE id = $1
      `, [accountId]);
      return result.rowCount === 1;
    },

    async recordSuccessfulLogin(accountId) {
      const result = await pool.query(`
        UPDATE identity_accounts
        SET failed_login_count = 0, locked_until = NULL,
            last_login_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'ACTIVE'
      `, [accountId]);
      return result.rowCount === 1;
    },

    async acceptTotpStep(accountId, step) {
      const result = await pool.query(`
        UPDATE identity_accounts
        SET mfa_last_accepted_step = $2, updated_at = now()
        WHERE id = $1 AND mfa_enabled = true
          AND (mfa_last_accepted_step IS NULL OR mfa_last_accepted_step < $2)
      `, [accountId, step]);
      return result.rowCount === 1;
    },

    async consumeRecoveryCode(accountId, recoveryHash) {
      const result = await pool.query(`
        UPDATE identity_accounts
        SET mfa_recovery_hashes = COALESCE((
          SELECT jsonb_agg(value)
          FROM jsonb_array_elements_text(mfa_recovery_hashes) AS value
          WHERE value <> $2
        ), '[]'::jsonb),
        updated_at = now()
        WHERE id = $1
          AND mfa_recovery_hashes @> to_jsonb(ARRAY[$2]::text[])
      `, [accountId, recoveryHash]);
      return result.rowCount === 1;
    },

    async createMfaEnrollmentChallenge({ accountId, challengeHash, pendingSecretCiphertext, pendingSecretNonce, pendingSecretKeyVersion, expiresAt, requestId = null }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`
          UPDATE identity_mfa_challenges SET consumed_at = now()
          WHERE account_id = $1 AND challenge_type = 'ENROLL' AND consumed_at IS NULL
        `, [accountId]);
        const result = await client.query(`
          INSERT INTO identity_mfa_challenges
            (account_id, challenge_hash, challenge_type, pending_secret_ciphertext,
             pending_secret_nonce, pending_secret_key_version, expires_at)
          SELECT $1, $2, 'ENROLL', $3, $4, $5, $6
          WHERE EXISTS (
            SELECT 1 FROM identity_accounts
            WHERE id = $1 AND account_type = 'STAFF' AND status = 'ACTIVE' AND mfa_enabled = false\n              AND (locked_until IS NULL OR locked_until <= now())
          )
          RETURNING id, expires_at
        `, [accountId, challengeHash, pendingSecretCiphertext, pendingSecretNonce, pendingSecretKeyVersion, expiresAt]);
        if (!result.rows?.[0]) { await client.query("ROLLBACK"); return null; }
        await client.query(`
          INSERT INTO identity_audit_events
            (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
          VALUES ($1, $1, 'STAFF_MFA_ENROLLMENT_STARTED', 'SUCCESS', $2, '{}'::jsonb)
        `, [accountId, requestId]);
        await client.query("COMMIT");
        return { id: result.rows[0].id, expiresAt: result.rows[0].expires_at };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async findMfaEnrollmentChallenge({ accountId, challengeHash }) {
      const result = await pool.query(`
        SELECT pending_secret_ciphertext, pending_secret_nonce, pending_secret_key_version
        FROM identity_mfa_challenges
        WHERE account_id = $1 AND challenge_hash = $2 AND challenge_type = 'ENROLL'
          AND consumed_at IS NULL AND expires_at > now() AND failed_attempts < 10
        LIMIT 1
      `, [accountId, challengeHash]);
      const row = result.rows?.[0];
      return row ? {
        pendingSecretCiphertext: row.pending_secret_ciphertext,
        pendingSecretNonce: row.pending_secret_nonce,
        pendingSecretKeyVersion: row.pending_secret_key_version
      } : null;
    },

    async recordMfaEnrollmentFailure({ accountId, challengeHash }) {
      const result = await pool.query(`
        UPDATE identity_mfa_challenges
        SET failed_attempts = LEAST(failed_attempts + 1, 10),
            consumed_at = CASE WHEN failed_attempts + 1 >= 10 THEN now() ELSE consumed_at END
        WHERE account_id = $1 AND challenge_hash = $2 AND challenge_type = 'ENROLL'
          AND consumed_at IS NULL AND expires_at > now() AND failed_attempts < 10
      `, [accountId, challengeHash]);
      return result.rowCount === 1;
    },

    async completeMfaEnrollment({ accountId, sessionId, challengeHash, step, recoveryHashes, requestId = null }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const challenge = await client.query(`
          SELECT id, pending_secret_ciphertext, pending_secret_nonce, pending_secret_key_version
          FROM identity_mfa_challenges
          WHERE account_id = $1 AND challenge_hash = $2 AND challenge_type = 'ENROLL'
            AND consumed_at IS NULL AND expires_at > now() AND failed_attempts < 10
          FOR UPDATE
        `, [accountId, challengeHash]);
        if (challenge.rowCount !== 1) { await client.query("ROLLBACK"); return false; }

        const account = await client.query(`
          UPDATE identity_accounts
          SET mfa_required = true, mfa_enabled = true,
              mfa_secret_ciphertext = $2, mfa_secret_nonce = $3,
              mfa_secret_key_version = $4, mfa_last_accepted_step = $5,
              mfa_recovery_hashes = $6::jsonb,
              failed_login_count = 0, locked_until = NULL, updated_at = now()
          WHERE id = $1 AND account_type = 'STAFF' AND status = 'ACTIVE'
            AND mfa_enabled = false AND (locked_until IS NULL OR locked_until <= now())
            AND (mfa_last_accepted_step IS NULL OR mfa_last_accepted_step < $5)
            AND EXISTS (
              SELECT 1 FROM identity_sessions
              WHERE id = $7 AND account_id = $1 AND auth_level = 'ENROLLMENT'
                AND revoked_at IS NULL AND idle_expires_at > now() AND absolute_expires_at > now()
            )
        `, [accountId, challenge.rows[0].pending_secret_ciphertext, challenge.rows[0].pending_secret_nonce,
          challenge.rows[0].pending_secret_key_version, step, JSON.stringify(recoveryHashes), sessionId]);
        if (account.rowCount !== 1) { await client.query("ROLLBACK"); return false; }

        await client.query(`
          UPDATE identity_mfa_challenges SET consumed_at = now()
          WHERE id = $1 AND consumed_at IS NULL
        `, [challenge.rows[0].id]);
        const promoted = await client.query(`
          UPDATE identity_sessions SET auth_level = 'MFA'
          WHERE id = $1 AND account_id = $2 AND auth_level = 'ENROLLMENT'
            AND revoked_at IS NULL AND idle_expires_at > now() AND absolute_expires_at > now()
        `, [sessionId, accountId]);
        if (promoted.rowCount !== 1) { await client.query("ROLLBACK"); return false; }

        await client.query(`
          UPDATE identity_sessions SET revoked_at = now(), revoke_reason = 'MFA_ENROLLED'
          WHERE account_id = $1 AND id <> $2 AND revoked_at IS NULL
        `, [accountId, sessionId]);
        await client.query(`
          INSERT INTO identity_audit_events
            (actor_account_id, target_account_id, event_code, outcome, request_id, metadata)
          VALUES ($1, $1, 'STAFF_MFA_ENROLLED', 'SUCCESS', $2, '{}'::jsonb)
        `, [accountId, requestId]);
        await client.query("COMMIT");
        return true;
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async createSession({ accountId, tokenHash, csrfTokenHash, authLevel, idleExpiresAt,
      absoluteExpiresAt, ipFingerprint = null, userAgentFingerprint = null }) {
      const result = await pool.query(`
        INSERT INTO identity_sessions
          (account_id, token_hash, csrf_token_hash, auth_level, idle_expires_at,
           absolute_expires_at, ip_fingerprint, user_agent_fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        RETURNING id
      `, [accountId, tokenHash, csrfTokenHash, authLevel, idleExpiresAt, absoluteExpiresAt, ipFingerprint, userAgentFingerprint]);
      if (!result.rows?.[0]) throw new Error("IDENTITY_SESSION_CREATE_FAILED");
      return { id: result.rows[0].id };
    },

    async findActiveSession(tokenHash) {
      const result = await pool.query(`
        SELECT sess.id AS session_id, sess.account_id, sess.auth_level, sess.csrf_token_hash, sess.idle_expires_at,
          sess.absolute_expires_at, sess.revoked_at, ia.status AS account_status, ia.must_change_password,
          ia.account_type, ia.student_id, s.student_number, s.academic_status, ia.staff_id, st.display_name, st.is_active AS staff_is_active,
          COALESCE((
            SELECT jsonb_agg(DISTINCT jsonb_build_object(
              'roleCode', r.code, 'isActive', true, 'collegeId', sra.college_id, 'departmentId', sra.department_id,
              'permissions', COALESCE((
                SELECT jsonb_agg(p.code) FROM role_permissions rp
                JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id
              ), '[]'::jsonb)
            )) FILTER (WHERE sra.id IS NOT NULL)
            FROM staff_role_assignments sra JOIN roles r ON r.id = sra.role_id
            WHERE sra.staff_id = ia.staff_id AND sra.revoked_at IS NULL
          ), '[]'::jsonb) AS assignments
        FROM identity_sessions sess
        JOIN identity_accounts ia ON ia.id = sess.account_id
        LEFT JOIN students s ON s.id = ia.student_id
        LEFT JOIN staff_accounts st ON st.id = ia.staff_id
        WHERE sess.token_hash = $1
        LIMIT 1
      `, [tokenHash]);
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.session_id,
        accountId: row.account_id,
        mustChangePassword: row.must_change_password,
        authLevel: row.auth_level,
        csrfTokenHash: row.csrf_token_hash,
        idleExpiresAt: row.idle_expires_at,
        absoluteExpiresAt: row.absolute_expires_at,
        revokedAt: row.revoked_at,
        accountStatus: row.account_status,
        linkedRecordActive: row.account_type === "STUDENT" ? row.academic_status !== "WITHDRAWN" : row.staff_is_active === true,
        principal: row.account_type === "STUDENT"
          ? { type: "STUDENT", studentId: row.student_id, studentNumber: row.student_number }
          : { type: "STAFF", staffId: row.staff_id, displayName: row.display_name, mfaRequired: true, assignments: row.auth_level === "ENROLLMENT" ? [] : (row.assignments ?? []) }
      };
    },

    async touchSession(sessionId, idleExpiresAt) {
      const result = await pool.query(`
        UPDATE identity_sessions
        SET last_seen_at = now(), idle_expires_at = LEAST($2, absolute_expires_at)
        WHERE id = $1 AND revoked_at IS NULL
          AND idle_expires_at > now() AND absolute_expires_at > now()
      `, [sessionId, idleExpiresAt]);
      return result.rowCount === 1;
    },


    async findForPasswordChange(sessionId) {
      const result = await pool.query(`
        SELECT ia.id, ia.password_hash, ia.status
        FROM identity_sessions sess
        JOIN identity_accounts ia ON ia.id = sess.account_id
        WHERE sess.id = $1 AND sess.revoked_at IS NULL
          AND sess.idle_expires_at > now() AND sess.absolute_expires_at > now()
        LIMIT 1
      `, [sessionId]);
      const row = result.rows?.[0];
      return row ? { id: row.id, passwordHash: row.password_hash, status: row.status } : null;
    },

    async changePassword({ accountId, sessionId, passwordHash }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const updated = await client.query(`
          UPDATE identity_accounts SET password_hash = $3, must_change_password = false,
            password_changed_at = now(), failed_login_count = 0, locked_until = NULL, updated_at = now()
          WHERE id = $1 AND status = 'ACTIVE'
            AND EXISTS (SELECT 1 FROM identity_sessions WHERE id = $2 AND account_id = $1 AND revoked_at IS NULL)
        `, [accountId, sessionId, passwordHash]);
        if (updated.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
        await client.query(`
          UPDATE identity_sessions SET revoked_at = now(), revoke_reason = 'PASSWORD_CHANGED'
          WHERE account_id = $1 AND id <> $2 AND revoked_at IS NULL
        `, [accountId, sessionId]);
        await client.query("COMMIT");
        return true;
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async revokeSession(tokenHash, reason = "REVOKED") {
      const result = await pool.query(`
        UPDATE identity_sessions SET revoked_at = now(), revoke_reason = $2
        WHERE token_hash = $1 AND revoked_at IS NULL
      `, [tokenHash, reason]);
      return result.rowCount === 1;
    }
  });
}
