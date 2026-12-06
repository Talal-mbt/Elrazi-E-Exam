/**
 * PostgreSQL read repository for exam eligibility.
 * Inject a trusted pg-compatible pool; never accept eligibility facts from clients.
 */
const fail = (code) => Object.assign(new Error(code), { code });

export function createStudentRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A trusted PostgreSQL-compatible pool is required.");
  }

  return {
    async listScopedStudents({ staffId, search = "", status = null, limit = 25, offset = 0 }) {
      if (typeof staffId !== "string" || !staffId ||
          typeof search !== "string" || search.length > 120 ||
          (status !== null && !["PENDING", "ACTIVE", "SUSPENDED", "GRADUATED", "WITHDRAWN"].includes(status)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw new TypeError("Invalid scoped student directory query.");
      }
      const result = await pool.query(`
        SELECT s.id AS student_id, s.student_number, s.academic_status,
          s.current_academic_year, co.code AS cohort_code, co.name AS cohort_name,
          p.name_en AS programme_name, d.name_en AS department_name,
          c.name_en AS college_name, c.id AS college_id, d.id AS department_id
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN colleges c ON c.id = d.college_id
        WHERE EXISTS (
          SELECT 1
          FROM staff_role_assignments sra
          JOIN role_permissions rp ON rp.role_id = sra.role_id
          JOIN permissions perm ON perm.id = rp.permission_id
          WHERE sra.staff_id = $1
            AND sra.revoked_at IS NULL
            AND perm.code = 'student.read'
            AND (
              (sra.college_id IS NULL AND sra.department_id IS NULL)
              OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                  AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
              OR (sra.department_id IS NULL AND sra.college_id = d.college_id)
            )
        )
          AND ($2 = '' OR s.student_number ILIKE '%' || $2 || '%'
            OR co.name ILIKE '%' || $2 || '%'
            OR p.name_en ILIKE '%' || $2 || '%'
            OR d.name_en ILIKE '%' || $2 || '%'
            OR c.name_en ILIKE '%' || $2 || '%')
          AND ($3::text IS NULL OR s.academic_status = $3)
        ORDER BY s.student_number ASC
        LIMIT $4 OFFSET $5
      `, [staffId, search.trim(), status, limit + 1, offset]);
      const rows = result.rows ?? [];
      return {
        items: rows.slice(0, limit).map((row) => ({
          studentId: row.student_id,
          studentNumber: row.student_number,
          academicStatus: row.academic_status,
          academicYearLevel: row.current_academic_year,
          cohortCode: row.cohort_code,
          cohortName: row.cohort_name,
          programmeName: row.programme_name,
          departmentName: row.department_name,
          collegeName: row.college_name,
          collegeId: row.college_id,
          departmentId: row.department_id
        })),
        limit,
        offset,
        hasMore: rows.length > limit
      };
    },

    async getScopedStudentRecord({ staffId, studentId }) {
      if (typeof staffId !== "string" || !staffId ||
          typeof studentId !== "string" || !/^[0-9a-f-]{36}$/i.test(studentId)) {
        throw new TypeError("Invalid scoped student record identifiers.");
      }
      const result = await pool.query(`
        SELECT s.id AS student_id, s.student_number, s.academic_status,
          s.current_academic_year, s.cohort_id, s.admitted_on, s.registration_method, p.duration_years,
          co.code AS cohort_code, co.name AS cohort_name,
          p.name_en AS programme_name, d.name_en AS department_name,
          c.name_en AS college_name, c.id AS college_id, d.id AS department_id,
          COALESCE(identity_case.status, 'NOT_SUBMITTED') AS identity_status
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN colleges c ON c.id = d.college_id
        LEFT JOIN LATERAL (
          SELECT iec.status FROM identity_enrollment_cases iec
          WHERE iec.student_id = s.id
          ORDER BY iec.submitted_at DESC LIMIT 1
        ) identity_case ON true
        WHERE s.id = $2 AND EXISTS (
          SELECT 1
          FROM staff_role_assignments sra
          JOIN role_permissions rp ON rp.role_id = sra.role_id
          JOIN permissions perm ON perm.id = rp.permission_id
          WHERE sra.staff_id = $1 AND sra.revoked_at IS NULL
            AND perm.code = 'student.read'
            AND (
              (sra.college_id IS NULL AND sra.department_id IS NULL)
              OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                  AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
              OR (sra.department_id IS NULL AND sra.college_id = d.college_id)
            )
        )
        LIMIT 1
      `, [staffId, studentId]);
      const row = result.rows?.[0];
      if (!row) return null;

      const registrations = await pool.query(`
        SELECT course.code AS course_code, course.name_en AS course_name,
          course.academic_year_level, semester.name AS semester_name,
          academic_year.label AS academic_year, registration.status,
          registration.registered_at
        FROM course_registrations registration
        JOIN course_offerings offering ON offering.id = registration.course_offering_id
        JOIN courses course ON course.id = offering.course_id
        JOIN semesters semester ON semester.id = offering.semester_id
        JOIN academic_years academic_year ON academic_year.id = semester.academic_year_id
        WHERE registration.student_id = $1
        ORDER BY academic_year.starts_on DESC NULLS LAST, semester.starts_on DESC NULLS LAST,
          course.code ASC
        LIMIT 200
      `, [studentId]);

      const events = await pool.query(`
        SELECT event_type, effective_on, previous_year_level, new_year_level,
          previous_status, new_status, reason_code, recorded_at
        FROM student_academic_events
        WHERE student_id = $1
        ORDER BY effective_on DESC, recorded_at DESC
        LIMIT 100
      `, [studentId]);

      return {
        studentId: row.student_id,
        studentNumber: row.student_number,
        cohortId: row.cohort_id,
        programmeDurationYears: row.duration_years,
        academicStatus: row.academic_status,
        academicYearLevel: row.current_academic_year,
        admittedOn: row.admitted_on,
        registrationMethod: row.registration_method,
        cohortCode: row.cohort_code,
        cohortName: row.cohort_name,
        programmeName: row.programme_name,
        departmentName: row.department_name,
        collegeName: row.college_name,
        collegeId: row.college_id,
        departmentId: row.department_id,
        identityStatus: row.identity_status,
        registrations: (registrations.rows ?? []).map(item => ({
          courseCode: item.course_code, courseName: item.course_name,
          academicYearLevel: item.academic_year_level, semesterName: item.semester_name,
          academicYear: item.academic_year, status: item.status, registeredAt: item.registered_at
        })),
        events: (events.rows ?? []).map(item => ({
          eventType: item.event_type, effectiveOn: item.effective_on,
          previousYearLevel: item.previous_year_level, newYearLevel: item.new_year_level,
          previousStatus: item.previous_status, newStatus: item.new_status,
          reasonCode: item.reason_code, reason: item.reason, recordedAt: item.recorded_at
        }))
      };
    },

    async getStudentManagementScope({ staffId, studentId }) {
      const result = await pool.query(`
        SELECT d.college_id, d.id AS department_id
        FROM students s
        LEFT JOIN cohorts co ON co.id = s.cohort_id
        LEFT JOIN programmes p ON p.id = co.programme_id
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE s.id = $2 AND EXISTS (
          SELECT 1 FROM staff_role_assignments sra
          JOIN role_permissions rp ON rp.role_id = sra.role_id
          JOIN permissions perm ON perm.id = rp.permission_id
          WHERE sra.staff_id = $1 AND sra.revoked_at IS NULL
            AND perm.code = 'student.manage'
            AND ((sra.college_id IS NULL AND sra.department_id IS NULL)
              OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                  AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
              OR (sra.department_id IS NULL AND sra.college_id = d.college_id))
        )
      `, [staffId, studentId]);
      return result.rows?.[0] ?? null;
    },

    async applyLifecycleEvent({ staffId, studentId, eventType, effectiveOn, reasonCode, reason, targetCohortId = null }) {
      const allowedEvents = ["ADMITTED","PROMOTED","REPEATED","FROZEN","REACTIVATED","TRANSFERRED","WITHDRAWN","GRADUATED"];
      if (!allowedEvents.includes(eventType) ||
          typeof effectiveOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) ||
          !Number.isFinite(Date.parse(effectiveOn + "T00:00:00Z")) ||
          typeof reasonCode !== "string" || !/^[A-Z0-9_]{2,40}$/.test(reasonCode) ||
          typeof reason !== "string" || reason.trim().length < 5 || reason.length > 1000 ||
          (eventType === "TRANSFERRED" && (typeof targetCohortId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetCohortId)))) {
        throw Object.assign(new Error("INVALID_STUDENT_LIFECYCLE_EVENT"), { code: "INVALID_STUDENT_LIFECYCLE_EVENT" });
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(`
          SELECT s.id, s.student_number, s.academic_status, s.current_academic_year,
            s.cohort_id, sip.identity_verified_at, co.programme_id, co.curriculum_id,
            p.duration_years, d.college_id, d.id AS department_id
          FROM students s
          LEFT JOIN student_identity_profiles sip ON sip.student_id = s.id
          LEFT JOIN cohorts co ON co.id = s.cohort_id
          LEFT JOIN programmes p ON p.id = co.programme_id
          LEFT JOIN departments d ON d.id = p.department_id
          WHERE s.id = $1 AND EXISTS (
            SELECT 1 FROM staff_role_assignments sra
            JOIN role_permissions rp ON rp.role_id = sra.role_id
            JOIN permissions perm ON perm.id = rp.permission_id
            WHERE sra.staff_id = $2 AND sra.revoked_at IS NULL
              AND perm.code = 'student.manage'
              AND ((sra.college_id IS NULL AND sra.department_id IS NULL)
                OR (sra.department_id IS NOT NULL AND sra.department_id = d.id
                    AND (sra.college_id IS NULL OR sra.college_id = d.college_id))
                OR (sra.department_id IS NULL AND sra.college_id = d.college_id))
          )
          FOR UPDATE OF s
        `, [studentId, staffId]);
        const current = locked.rows?.[0];
        if (!current) throw fail("STUDENT_RECORD_NOT_FOUND");
        let nextStatus = current.academic_status;
        let nextYear = current.current_academic_year;
        let nextCohortId = current.cohort_id;
        let admittedOn = null;

        const requireActive = () => { if (current.academic_status !== "ACTIVE") throw fail("STUDENT_LIFECYCLE_TRANSITION_INVALID"); };
        const verifyCurriculum = async ({ throughYear = null, allYears = false }) => {
          if (!current.curriculum_id) throw fail("CURRICULUM_NOT_CONFIGURED");
          const progress = await client.query(`
            SELECT COUNT(*)::integer AS required,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM course_offerings offering
                JOIN course_registrations registration
                  ON registration.course_offering_id = offering.id
                WHERE offering.course_id = course.id
                  AND registration.student_id = $1
                  AND registration.status = 'COMPLETED'
              ))::integer AS completed
            FROM courses course
            WHERE course.curriculum_id = $2 AND course.is_core = true
              AND ($3::boolean = true OR course.academic_year_level = $4)
          `, [studentId, current.curriculum_id, allYears, throughYear]);
          const required = Number(progress.rows?.[0]?.required ?? 0);
          const completed = Number(progress.rows?.[0]?.completed ?? 0);
          if (required === 0 || completed !== required) throw fail("CURRICULUM_REQUIREMENTS_INCOMPLETE");
          const outstanding = await client.query(`
            SELECT COUNT(*)::integer AS total
            FROM course_registrations
            WHERE student_id = $1 AND status IN ('REGISTERED','INCOMPLETE')
          `, [studentId]);
          if (Number(outstanding.rows?.[0]?.total ?? 0) > 0) throw fail("COURSE_REGISTRATIONS_OUTSTANDING");
        };

        switch (eventType) {
          case "ADMITTED":
            if (current.academic_status !== "PENDING" || !current.cohort_id || !current.identity_verified_at) throw fail("STUDENT_ADMISSION_REQUIREMENTS_NOT_MET");
            nextStatus = "ACTIVE"; nextYear = 1; admittedOn = effectiveOn;
            break;
          case "PROMOTED":
            requireActive();
            if (!current.current_academic_year || !current.duration_years || current.current_academic_year >= current.duration_years) throw fail("PROGRAMME_YEAR_LIMIT_REACHED");
            await verifyCurriculum({ throughYear: current.current_academic_year });
            nextYear = current.current_academic_year + 1;
            break;
          case "REPEATED":
            requireActive();
            if (!current.current_academic_year) throw fail("STUDENT_ACADEMIC_YEAR_MISSING");
            break;
          case "FROZEN":
            requireActive(); nextStatus = "SUSPENDED";
            break;
          case "REACTIVATED":
            if (current.academic_status !== "SUSPENDED") throw fail("STUDENT_LIFECYCLE_TRANSITION_INVALID");
            nextStatus = "ACTIVE";
            break;
          case "TRANSFERRED": {
            requireActive();
            const target = await client.query(`
              SELECT id, programme_id, curriculum_id, is_active
              FROM cohorts WHERE id = $1
            `, [targetCohortId]);
            const cohort = target.rows?.[0];
            if (!cohort || !cohort.is_active) throw fail("TRANSFER_COHORT_NOT_AVAILABLE");
            if (cohort.programme_id !== current.programme_id || cohort.curriculum_id !== current.curriculum_id) throw fail("TRANSFER_REQUIRES_CREDIT_MAPPING");
            nextCohortId = cohort.id;
            break;
          }
          case "WITHDRAWN":
            if (!["ACTIVE","SUSPENDED"].includes(current.academic_status)) throw fail("STUDENT_LIFECYCLE_TRANSITION_INVALID");
            nextStatus = "WITHDRAWN";
            await client.query("UPDATE course_registrations SET status = 'DROPPED' WHERE student_id = $1 AND status = 'REGISTERED'", [studentId]);
            break;
          case "GRADUATED":
            requireActive();
            if (!current.duration_years || !current.current_academic_year || current.current_academic_year < current.duration_years) throw fail("PROGRAMME_COMPLETION_NOT_REACHED");
            await verifyCurriculum({ allYears: true });
            nextStatus = "GRADUATED";
            break;
        }

        await client.query(`
          UPDATE students SET academic_status = $2, current_academic_year = $3,
            cohort_id = $4, admitted_on = COALESCE($5, admitted_on), updated_at = now()
          WHERE id = $1
        `, [studentId, nextStatus, nextYear, nextCohortId, admittedOn]);
        const inserted = await client.query(`
          INSERT INTO student_academic_events
            (student_id, event_type, effective_on, previous_cohort_id, new_cohort_id,
             previous_year_level, new_year_level, previous_status, new_status,
             reason_code, reason, recorded_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
          RETURNING id, event_type, effective_on, previous_year_level, new_year_level,
            previous_status, new_status, reason_code, recorded_at
        `, [studentId, eventType, effectiveOn, current.cohort_id, nextCohortId,
            current.current_academic_year, nextYear, current.academic_status, nextStatus,
            reasonCode, reason.trim(), staffId]);
        await client.query(`
          INSERT INTO audit_events (actor_staff_id, action, entity_type, entity_id, metadata)
          VALUES ($1,'STUDENT_LIFECYCLE_EVENT_RECORDED','STUDENT',$2,
            jsonb_build_object('event_type',$3,'reason_code',$4,'effective_on',$5))
        `, [staffId, studentId, eventType, reasonCode, effectiveOn]);
        await client.query("COMMIT");
        return { ...inserted.rows[0], studentId, academicStatus: nextStatus, academicYearLevel: nextYear };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },

    async getExamEligibilityRecord({ studentId, examinationId }) {
      if (!studentId || !examinationId) throw new TypeError("studentId and examinationId are required.");

      const result = await pool.query(`
        SELECT
          s.id AS student_id,
          s.academic_status,
          COALESCE(identity_case.status, 'NOT_VERIFIED') AS identity_status,
          CASE WHEN cr.status = 'REGISTERED' THEN 'REGISTERED' ELSE 'NOT_REGISTERED' END
            AS course_registration_status,
          CASE WHEN e.id IS NOT NULL THEN 'ASSIGNED' ELSE 'NOT_ASSIGNED' END
            AS exam_assignment_status,
          e.status AS exam_status,
          e.opens_at,
          e.closes_at,
          e.max_attempts,
          COUNT(a.id)::integer AS attempts_used
        FROM students s
        LEFT JOIN LATERAL (
          SELECT c.status
          FROM identity_enrollment_cases c
          WHERE c.student_id = s.id
          ORDER BY c.submitted_at DESC
          LIMIT 1
        ) identity_case ON true
        LEFT JOIN examinations e ON e.id = $2
        LEFT JOIN course_registrations cr
          ON cr.student_id = s.id
         AND cr.course_offering_id = e.course_offering_id
         AND cr.status = 'REGISTERED'
        LEFT JOIN exam_attempts a
          ON a.student_id = s.id
         AND a.examination_id = e.id
         AND a.status <> 'VOIDED'
        WHERE s.id = $1
        GROUP BY s.id, s.academic_status, identity_case.status, cr.status,
                 e.id, e.status, e.opens_at, e.closes_at, e.max_attempts
      `, [studentId, examinationId]);

      const row = result.rows?.[0];
      if (!row) return null;
      return {
        studentId: row.student_id,
        identityStatus: row.identity_status,
        academicStatus: row.academic_status,
        courseRegistrationStatus: row.course_registration_status,
        examAssignmentStatus: row.exam_assignment_status,
        examStatus: row.exam_status,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
        maxAttempts: row.max_attempts,
        attemptsUsed: row.attempts_used
      };
    }
  };
}
