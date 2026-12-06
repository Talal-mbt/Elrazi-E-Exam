import { createAttemptRouteHandler } from "./attempt-routes.mjs";
import { securityHeaders } from "./security-headers.mjs";
import { isTrustedHost, isTrustedRequestOrigin } from "./origin-guard.mjs";
import { buildCsrfCookie, buildExpiredSessionCookies, buildSessionCookie, readCookie } from "../auth/local-session.mjs";

const send = (res, status, payload) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...securityHeaders({ production: process.env.NODE_ENV === "production" }) });
  res.end(JSON.stringify(payload));
};
async function body(req, limit = 65536) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("PAYLOAD_TOO_LARGE"), { code: "PAYLOAD_TOO_LARGE" });
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("INVALID_JSON"), { code: "INVALID_JSON" }); }
}
const statusFor = (code) => ({
  STUDENT_RECORD_NOT_FOUND: 404, INVALID_STUDENT_ID: 400, INVALID_STUDENT_LIFECYCLE_EVENT: 422,
  STUDENT_LIFECYCLE_TRANSITION_INVALID: 409, STUDENT_ADMISSION_REQUIREMENTS_NOT_MET: 409,
  PROGRAMME_YEAR_LIMIT_REACHED: 409, STUDENT_ACADEMIC_YEAR_MISSING: 409,
  TRANSFER_COHORT_NOT_AVAILABLE: 409, TRANSFER_REQUIRES_CREDIT_MAPPING: 409,
  PROGRAMME_COMPLETION_NOT_REACHED: 409, CURRICULUM_NOT_CONFIGURED: 409,
  CURRICULUM_REQUIREMENTS_INCOMPLETE: 409, COURSE_REGISTRATIONS_OUTSTANDING: 409,
  STUDENT_LIFECYCLE_NOT_CONFIGURED: 503,
  EXAM_ATTEMPTS_IN_PROGRESS: 409, EXAM_NOT_CLOSABLE: 409, RESULTS_NOT_READY: 409, RESULTS_EMPTY: 409, INVALID_RESULT_PUBLICATION: 400, BULK_GRADING_UNAVAILABLE: 503, STUDENT_RESULTS_UNAVAILABLE: 503,
  INVALID_QUESTION_IMPORT: 422, QUESTION_IMPORT_DUPLICATES: 409, QUESTION_IMPORT_NOT_CONFIGURED: 503,
  AUTHENTICATION_REQUIRED: 401, INVALID_CREDENTIALS: 401, PASSWORD_POLICY_VIOLATION: 422, PASSWORD_INVALID: 422, PASSWORD_CHANGE_FAILED: 409, PASSWORD_CHANGE_REQUIRED: 403, CSRF_VALIDATION_FAILED: 403, STAFF_MFA_ENROLLMENT_REQUIRED: 403, STAFF_MFA_UNAVAILABLE: 503, MFA_REQUIRED: 401, MFA_INVALID_OR_REPLAYED: 401,
  ORIGIN_NOT_ALLOWED: 403,
  HOST_NOT_ALLOWED: 403,
  MFA_REQUIRED: 403, MFA_ENROLLMENT_REQUIRED: 403, MFA_ENROLLMENT_CHALLENGE_INVALID: 401, MFA_ENROLLMENT_UNAVAILABLE: 503, INVALID_ACCESS_TOKEN: 401,
  ACCOUNT_INACTIVE_OR_UNLINKED: 403,
  STUDENT_AUTHENTICATION_REQUIRED: 401, FORBIDDEN: 403, STUDENT_ADMIN_UNAVAILABLE: 503, STAFF_DIRECTORY_UNAVAILABLE: 503, STAFF_DETAIL_UNAVAILABLE: 503, STAFF_ROLE_CATALOG_UNAVAILABLE: 503, STAFF_ROLE_MANAGEMENT_UNAVAILABLE: 503, STAFF_ROLE_AUDIT_FAILED: 503, STAFF_ACCOUNT_INVITATION_UNAVAILABLE: 503, STAFF_ACCOUNT_ACCESS_UNAVAILABLE: 503, STAFF_ACCOUNT_AUDIT_FAILED: 503, STAFF_ACCOUNT_ALREADY_EXISTS_OR_LOGIN_TAKEN: 409, STAFF_ACCOUNT_NOT_FOUND: 404, STAFF_ACCOUNT_ALREADY_DISABLED: 409, STAFF_ACCOUNT_NOT_DISABLED: 409, LAST_SECURITY_ADMIN_CANNOT_BE_DISABLED: 409, SELF_STAFF_ACCOUNT_DISABLE_NOT_ALLOWED: 409, INVALID_STAFF_ACCOUNT_ACTION: 400, INVALID_STAFF_LOGIN_IDENTIFIER: 400, SELF_STAFF_ACCOUNT_INVITE_NOT_ALLOWED: 409, STAFF_ACCOUNT_NOT_ASSIGNABLE: 409, STAFF_SCOPE_NOT_FOUND: 404, INVALID_STAFF_SCOPE: 400, STAFF_ROLE_NOT_FOUND: 404, STAFF_ROLE_NOT_ASSIGNABLE: 403, STAFF_ROLE_ALREADY_ASSIGNED: 409, STAFF_ROLE_ASSIGNMENT_NOT_FOUND: 404, INVALID_STAFF_ROLE: 400, INVALID_STAFF_ROLE_ASSIGNMENT: 400, SELF_ROLE_ASSIGNMENT_NOT_ALLOWED: 409, PROTECTED_STAFF_ROLE: 403, INVALID_STAFF_ID: 400, STAFF_RECORD_NOT_FOUND: 404, AUDIT_LOG_UNAVAILABLE: 503, INVALID_AUDIT_QUERY: 400,
  COURSE_NOT_FOUND: 404, QUESTION_NOT_FOUND: 404, EXAM_NOT_FOUND: 404,
  COURSE_OFFERING_NOT_FOUND: 404, STUDENT_NOT_FOUND: 404,
  INVALID_JSON: 400, INVALID_PAGINATION: 400, INVALID_STUDENT_DIRECTORY_QUERY: 400, INVALID_STAFF_DIRECTORY_QUERY: 400, PAYLOAD_TOO_LARGE: 413,
  QUESTION_NOT_SUBMITTABLE: 409, QUESTION_NOT_REVIEWABLE: 409,
  QUESTION_NOT_EDITABLE: 409, QUESTION_DUPLICATE: 409, QUESTION_ALREADY_RETIRED: 409,
  SELF_APPROVAL_NOT_ALLOWED: 409, INVALID_QUESTION_DRAFT: 422,
  INVALID_EXAM_DRAFT: 422, QUESTION_SET_INVALID: 422,
  QUESTION_SET_INCOMPLETE: 409, EXAM_NOT_DRAFT: 409,
  EXAM_NOT_CLOSED: 409, RESULTS_NOT_READY: 409,
  IDENTITY_CASE_NOT_FOUND: 404, IDENTITY_CASE_STATE_CONFLICT: 409,
  RATE_LIMIT_EXCEEDED: 429, RATE_LIMIT_STORAGE_UNAVAILABLE: 503, RATE_LIMIT_PRINCIPAL_INVALID: 401,
  PRE_AUTH_RATE_LIMIT_UNAVAILABLE: 503, PRE_AUTH_CLIENT_ADDRESS_UNAVAILABLE: 503
}[code] ?? 400);

/** One authenticated API router for student portal, question bank, exam setup and attempts. */
export function createApiRouteHandler({ authenticationService, attemptService, studentPortalService, questionService, examinationService, resultService, identityReviewService, studentAdminService = null, staffDirectoryService = null, auditLogService = null, transactionContext = null, rateLimiter = null, preAuthRateLimiter = null }) {
  if (!authenticationService || !attemptService || !studentPortalService || !questionService || !examinationService || !resultService || !identityReviewService) {
    throw new TypeError("All API services and authenticationService must be configured.");
  }
  const attemptRoutes = createAttemptRouteHandler({ authenticationService, attemptService, transactionContext, rateLimiter });
  return async function handle(req, res) {
    const attemptHandled = await attemptRoutes(req, res);
    if (attemptHandled) return true;
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const route = [
      { method: "POST", regex: /^\/v1\/auth\/login$/, key: "auth-login" },
      { method: "GET", regex: /^\/v1\/auth\/session$/, key: "auth-session" },
      { method: "POST", regex: /^\/v1\/auth\/logout$/, key: "auth-logout" },
      { method: "POST", regex: /^\/v1\/auth\/password$/, key: "auth-password" },
      { method: "POST", regex: /^\/v1\/auth\/mfa\/enroll\/start$/, key: "auth-mfa-enroll-start" },
      { method: "POST", regex: /^\/v1\/auth\/mfa\/enroll\/verify$/, key: "auth-mfa-enroll-verify" },
      { method: "GET", regex: /^\/v1\/me\/academic-profile$/, key: "profile" },
      { method: "GET", regex: /^\/v1\/me\/examinations$/, key: "examinations" },
      { method: "GET", regex: /^\/v1\/me\/results$/, key: "student-results" },
      { method: "GET", regex: /^\/v1\/admin\/students$/, key: "admin-students" },
      { method: "GET", regex: /^\/v1\/admin\/staff$/, key: "admin-staff-directory" },
      { method: "GET", regex: /^\/v1\/admin\/staff\/roles$/, key: "admin-staff-role-catalog" },
      { method: "POST", regex: /^\/v1\/admin\/staff\/([0-9a-f-]{36})\/invite$/i, key: "admin-staff-invite" },
      { method: "POST", regex: /^\/v1\/admin\/staff\/([0-9a-f-]{36})\/access$/i, key: "admin-staff-access" },
      { method: "POST", regex: /^\/v1\/admin\/staff\/([0-9a-f-]{36})\/roles$/i, key: "admin-staff-role-assign" },
      { method: "DELETE", regex: /^\/v1\/admin\/staff\/([0-9a-f-]{36})\/roles\/([0-9a-f-]{36})$/i, key: "admin-staff-role-revoke" },
      { method: "GET", regex: /^\/v1\/admin\/staff\/([0-9a-f-]{36})$/i, key: "admin-staff-detail" },
      { method: "GET", regex: /^\/v1\/admin\/audit-events$/, key: "admin-audit-events" },
      { method: "GET", regex: /^\/v1\/admin\/students\/([0-9a-f-]{36})$/i, key: "admin-student-record" },
      { method: "POST", regex: /^\/v1\/admin\/students\/([0-9a-f-]{36})\/lifecycle$/i, key: "admin-student-lifecycle" },
      { method: "GET", regex: /^\/v1\/admin\/course-offerings$/, key: "admin-offerings" },
      { method: "GET", regex: /^\/v1\/admin\/course-offerings\/([0-9a-f-]{36})\/examinations$/i, key: "admin-exams" },
      { method: "GET", regex: /^\/v1\/admin\/courses\/([0-9a-f-]{36})\/questions$/i, key: "question-list" },
      { method: "POST", regex: /^\/v1\/admin\/courses\/([0-9a-f-]{36})\/questions$/i, key: "question-create" },
      { method: "POST", regex: /^\/v1\/admin\/courses\/([0-9a-f-]{36})\/questions\/bulk-import$/i, key: "question-bulk-import" },
      { method: "PUT", regex: new RegExp("^/v1/admin/questions/([0-9a-f-]{36})$", "i"), key: "question-update" },
      { method: "POST", regex: new RegExp("^/v1/admin/questions/([0-9a-f-]{36})/retire$", "i"), key: "question-retire" },
      { method: "POST", regex: /^\/v1\/admin\/questions\/([0-9a-f-]{36})\/submit$/i, key: "question-submit" },
      { method: "POST", regex: /^\/v1\/admin\/questions\/([0-9a-f-]{36})\/approve$/i, key: "question-approve" },
      { method: "POST", regex: /^\/v1\/admin\/examinations$/, key: "exam-create" },
      { method: "POST", regex: /^\/v1\/admin\/examinations\/([0-9a-f-]{36})\/close$/i, key: "exam-close" },
      { method: "POST", regex: /^\/v1\/admin\/examinations\/([0-9a-f-]{36})\/grade-pending$/i, key: "exam-grade-pending" },
      { method: "POST", regex: /^\/v1\/admin\/examinations\/([0-9a-f-]{36})\/publish-results$/i, key: "result-publish" },
      { method: "POST", regex: /^\/v1\/admin\/examinations\/([0-9a-f-]{36})\/activate$/i, key: "exam-activate" },
      { method: "GET", regex: /^\/v1\/admin\/examinations\/([0-9a-f-]{36})\/results$/i, key: "admin-results" },
      { method: "GET", regex: /^\/v1\/admin\/identity-cases$/, key: "identity-queue" },
      { method: "POST", regex: /^\/v1\/admin\/identity-cases\/([0-9a-f-]{36})\/decision$/i, key: "identity-decision" }
    ].map(x => ({ ...x, match: path.match(x.regex) })).find(x => x.match);
    if (!route) return false;
    if (req.method !== route.method) {
      res.setHeader?.("allow", route.method);
      send(res, 405, { error: "METHOD_NOT_ALLOWED" });
      return true;
    }
    if (!isTrustedHost(req)) {
      send(res, 403, { error: "HOST_NOT_ALLOWED" });
      return true;
    }
    if (route.method !== "GET" && !isTrustedRequestOrigin(req)) {
      send(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
      return true;
    }
    try {
      if (route.key === "auth-login") {
        if (typeof authenticationService.login !== "function") {
          send(res, 503, { error: "LOCAL_AUTHENTICATION_UNAVAILABLE" });
          return true;
        }
        const loginInput = await body(req, 8192);
        if (!preAuthRateLimiter || typeof preAuthRateLimiter.consume !== "function") {
          throw Object.assign(new Error("PRE_AUTH_RATE_LIMIT_UNAVAILABLE"), { code: "PRE_AUTH_RATE_LIMIT_UNAVAILABLE" });
        }
        const consumeLoginQuota = () => preAuthRateLimiter.consume({
          identifier: loginInput.identifier,
          request: req
        });
        const loginQuota = transactionContext
          ? await transactionContext.run({ type: "SERVICE" }, consumeLoginQuota)
          : await consumeLoginQuota();
        if (!loginQuota.allowed) {
          res.setHeader?.("retry-after", String(loginQuota.retryAfterSeconds));
          send(res, 429, { error: "RATE_LIMIT_EXCEEDED", retryAfterSeconds: loginQuota.retryAfterSeconds });
          return true;
        }
        const credentials = await authenticationService.login(loginInput);
        const production = process.env.NODE_ENV === "production";
        res.setHeader?.("set-cookie", [
          buildSessionCookie(credentials.sessionToken, { production, maxAgeSeconds: 30 * 60 }),
          buildCsrfCookie(credentials.csrfToken, { production, maxAgeSeconds: 30 * 60 })
        ]);
        send(res, 200, { data: { principal: credentials.principal, authLevel: credentials.authLevel, mustChangePassword: credentials.mustChangePassword, idleExpiresAt: credentials.idleExpiresAt, absoluteExpiresAt: credentials.absoluteExpiresAt } });
        return true;
      }
      if (route.key === "auth-session") {
        if (typeof authenticationService.authenticateRequest !== "function") throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
        const session = await authenticationService.authenticateRequest(req);
        if (session.sessionToken && session.csrfToken) {
          const production = process.env.NODE_ENV === "production";
          res.setHeader?.("set-cookie", [buildSessionCookie(session.sessionToken, { production, maxAgeSeconds: 30 * 60 }), buildCsrfCookie(session.csrfToken, { production, maxAgeSeconds: 30 * 60 })]);
        }
        send(res, 200, { data: { principal: session.principal, authLevel: session.authLevel, mustChangePassword: session.mustChangePassword } });
        return true;
      }
      if (route.key === "auth-password") {
        if (typeof authenticationService.authenticateRequest !== "function" || typeof authenticationService.changePassword !== "function") throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
        const session = await authenticationService.authenticateRequest(req);
        const data = await body(req);
        const result = await authenticationService.changePassword({ sessionId: session.sessionId, currentPassword: data.currentPassword, newPassword: data.newPassword });
        send(res, 200, { data: result });
        return true;
      }
      if (route.key === "auth-logout") {
        if (typeof authenticationService.authenticateRequest !== "function" || typeof authenticationService.logout !== "function") throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
        await authenticationService.authenticateRequest(req);
        const production = process.env.NODE_ENV === "production";
        const sessionCookieName = production ? "__Host-elrazi_session" : "elrazi_session";
        const sessionToken = readCookie(req.headers?.cookie, sessionCookieName);
        await authenticationService.logout(sessionToken);
        res.setHeader?.("set-cookie", buildExpiredSessionCookies({ production }));
        send(res, 200, { data: { signedOut: true } });
        return true;
      }
      const authenticated = typeof authenticationService.authenticateRequest === "function"
        ? await authenticationService.authenticateRequest(req)
        : { principal: await authenticationService.authenticateAuthorizationHeader(req.headers?.authorization) };
      const principal = authenticated.principal;
      if (["admin-staff-invite", "admin-staff-access"].includes(route.key) &&
          (principal?.type !== "STAFF" || authenticated.authLevel !== "MFA")) {
        send(res, 403, { error: "MFA_REQUIRED" });
        return true;
      }
      if (authenticated.authLevel === "ENROLLMENT" && !["auth-session", "auth-logout", "auth-password", "auth-mfa-enroll-start", "auth-mfa-enroll-verify"].includes(route.key)) {
        send(res, 403, { error: "MFA_ENROLLMENT_REQUIRED" });
        return true;
      }
      if (authenticated.mustChangePassword && !["auth-session", "auth-logout", "auth-password"].includes(route.key)) {
        send(res, 403, { error: "PASSWORD_CHANGE_REQUIRED" });
        return true;
      }
      if (authenticated.sessionToken && authenticated.csrfToken) {
        const production = process.env.NODE_ENV === "production";
        res.setHeader?.("set-cookie", [buildSessionCookie(authenticated.sessionToken, { production, maxAgeSeconds: 30 * 60 }), buildCsrfCookie(authenticated.csrfToken, { production, maxAgeSeconds: 30 * 60 })]);
      }
      if (rateLimiter) {
        const consume = () => rateLimiter.consume({ principal, routeKey: route.key });
        const limit = transactionContext ? await transactionContext.run(principal, consume) : await consume();
        if (!limit.allowed) {
          res.setHeader?.("retry-after", String(limit.retryAfterSeconds));
          send(res, 429, { error: "RATE_LIMIT_EXCEEDED", retryAfterSeconds: limit.retryAfterSeconds });
          return true;
        }
      }
      const data = route.method !== "GET" ? await body(req, route.key === "question-bulk-import" ? 4_000_000 : 65_536) : {};
      const execute = async () => {
      let result;
      switch (route.key) {
        case "auth-mfa-enroll-start":
          result = await authenticationService.startMfaEnrollment({
            ...authenticated,
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "auth-mfa-enroll-verify":
          result = await authenticationService.verifyMfaEnrollment({
            ...authenticated,
            challengeToken: data.challengeToken,
            code: data.code,
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "profile": result = await studentPortalService.profile({ principal }); break;
        case "examinations": result = await studentPortalService.examinations({ principal }); break;
        case "student-results": result = await resultService.studentResults({ principal }); break;
        case "admin-student-lifecycle":
          if (!studentAdminService) throw Object.assign(new Error("STUDENT_ADMIN_UNAVAILABLE"), { code: "STUDENT_ADMIN_UNAVAILABLE" });
          result = await studentAdminService.recordLifecycleEvent({ principal, studentId: route.match[1], eventType: data.eventType, effectiveOn: data.effectiveOn, reasonCode: data.reasonCode, reason: data.reason, targetCohortId: data.targetCohortId ?? null }); break;
        case "admin-student-record":
          if (!studentAdminService) throw Object.assign(new Error("STUDENT_ADMIN_UNAVAILABLE"), { code: "STUDENT_ADMIN_UNAVAILABLE" });
          result = await studentAdminService.getRecord({ principal, studentId: route.match[1] }); break;
        case "admin-staff-invite":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_ACCOUNT_INVITATION_UNAVAILABLE"), { code: "STAFF_ACCOUNT_INVITATION_UNAVAILABLE" });
          result = await staffDirectoryService.inviteAccount({
            principal, targetStaffId: route.match[1], loginIdentifier: data.loginIdentifier,
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "admin-staff-access":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_ACCOUNT_ACCESS_UNAVAILABLE"), { code: "STAFF_ACCOUNT_ACCESS_UNAVAILABLE" });
          result = await staffDirectoryService.updateAccountAccess({
            principal, targetStaffId: route.match[1], action: data.action,
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "admin-staff-role-assign":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_ROLE_MANAGEMENT_UNAVAILABLE"), { code: "STAFF_ROLE_MANAGEMENT_UNAVAILABLE" });
          result = await staffDirectoryService.assignRole({
            principal, targetStaffId: route.match[1], roleCode: data.roleCode,
            collegeId: data.collegeId ?? null, departmentId: data.departmentId ?? null,
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "admin-staff-role-revoke":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_ROLE_MANAGEMENT_UNAVAILABLE"), { code: "STAFF_ROLE_MANAGEMENT_UNAVAILABLE" });
          result = await staffDirectoryService.revokeRole({
            principal, targetStaffId: route.match[1], assignmentId: route.match[2],
            requestId: typeof req.headers?.["x-request-id"] === "string" ? req.headers["x-request-id"].slice(0, 128) : null
          }); break;
        case "admin-staff-role-catalog":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_DIRECTORY_UNAVAILABLE"), { code: "STAFF_DIRECTORY_UNAVAILABLE" });
          result = await staffDirectoryService.listAssignableRoles({ principal }); break;
        case "admin-staff-directory":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_DIRECTORY_UNAVAILABLE"), { code: "STAFF_DIRECTORY_UNAVAILABLE" });
          result = await staffDirectoryService.list({ principal, search: url.searchParams.get("search") ?? "", status: url.searchParams.get("status") || null, limit: Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25)), offset: Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0) }); break;
        case "admin-staff-detail":
          if (!staffDirectoryService) throw Object.assign(new Error("STAFF_DIRECTORY_UNAVAILABLE"), { code: "STAFF_DIRECTORY_UNAVAILABLE" });
          result = await staffDirectoryService.getDetail({ principal, targetStaffId: route.match[1] }); break;
        case "admin-audit-events":
          if (!auditLogService) throw Object.assign(new Error("AUDIT_LOG_UNAVAILABLE"), { code: "AUDIT_LOG_UNAVAILABLE" });
          result = await auditLogService.list({ principal, eventCode: url.searchParams.get("eventCode") ?? "", outcome: url.searchParams.get("outcome") || null, limit: Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25)), offset: Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0) }); break;
        case "admin-students":
          if (!studentAdminService) throw Object.assign(new Error("STUDENT_ADMIN_UNAVAILABLE"), { code: "STUDENT_ADMIN_UNAVAILABLE" });
          result = await studentAdminService.list({ principal, search: url.searchParams.get("search") ?? "", status: url.searchParams.get("status") || null, limit: Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25)), offset: Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0) }); break;
        case "admin-offerings": result = await examinationService.listOfferings({ principal }); break;
        case "admin-exams": result = await examinationService.listForOffering({ principal, courseOfferingId: route.match[1] }); break;
        case "question-list": result = await questionService.list({ principal, courseId: route.match[1], limit: Number(url.searchParams.get("limit") ?? 50), offset: Number(url.searchParams.get("offset") ?? 0) }); break;
        case "question-create": result = await questionService.create({ principal, courseId: route.match[1], draft: data }); break;
        case "question-bulk-import": result = await questionService.bulkCreateDrafts({ principal, courseId: route.match[1], sourceFilename: data.sourceFilename, drafts: data.drafts }); break;
        case "question-update": result = await questionService.updateDraft({ principal, questionId: route.match[1], draft: data, reason: data.reason }); break;
        case "question-retire": result = await questionService.retire({ principal, questionId: route.match[1], reason: data.reason }); break;
        case "question-submit": result = await questionService.submit({ principal, questionId: route.match[1] }); break;
        case "question-approve": result = await questionService.approve({ principal, questionId: route.match[1] }); break;
        case "exam-create": result = await examinationService.create({ principal, draft: data }); break;
        case "exam-activate": result = await examinationService.activate({ principal, examinationId: route.match[1] }); break;
        case "exam-close": result = await examinationService.close({ principal, examinationId: route.match[1] }); break;
        case "exam-grade-pending": result = await resultService.gradePending({ principal, examinationId: route.match[1], limit: 250 }); break;
        case "result-publish": result = await resultService.publish({ principal, examinationId: route.match[1] }); break;
        case "admin-results": result = await resultService.adminResults({ principal, examinationId: route.match[1] }); break;
        case "identity-queue": result = await identityReviewService.listCases({ principal, limit: Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25)), offset: Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0) }); break;
        case "identity-decision": result = await identityReviewService.decide({ principal, caseId: route.match[1], expectedStatus: data.expectedStatus, nextStatus: data.nextStatus, studentId: data.studentId, reason: data.reason }); break;
      }
      return result;
      };
      const result = transactionContext ? await transactionContext.run(principal, execute) : await execute();
      send(res, ["question-create", "question-bulk-import", "exam-create", "admin-staff-invite"].includes(route.key) ? 201 : 200, { data: result });
    } catch (error) {
      send(res, statusFor(error?.code), { error: error?.code ?? "REQUEST_FAILED", details: error?.details });
    }
    return true;
  };
}
