import { securityHeaders } from "./security-headers.mjs";
import { isTrustedHost, isTrustedRequestOrigin } from "./origin-guard.mjs";
import { buildCsrfCookie, buildSessionCookie } from "../auth/local-session.mjs";

const send = (res, status, payload) => {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...securityHeaders({ production: process.env.NODE_ENV === "production" })
  });
  res.end(JSON.stringify(payload));
};

async function readJson(req, limit = 65536) {
  const chunks = [];
  let size = 0;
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
  AUTHENTICATION_REQUIRED: 401,
  CSRF_VALIDATION_FAILED: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  MFA_ENROLLMENT_REQUIRED: 403,
  ORIGIN_NOT_ALLOWED: 403,
  HOST_NOT_ALLOWED: 403,
  MFA_REQUIRED: 403,
  INVALID_ACCESS_TOKEN: 401,
  ACCOUNT_INACTIVE_OR_UNLINKED: 403,
  FORBIDDEN: 403,
  STUDENT_NOT_ELIGIBLE: 403,
  ATTEMPT_NOT_FOUND: 404,
  EXAM_NOT_FOUND: 404,
  ANSWER_NOT_ACCEPTED: 409,
  ATTEMPT_ALREADY_CLOSED: 409,
  ATTEMPT_DEADLINE_PASSED: 409,
  EXAM_NOT_OPEN: 409,
  EXAM_CLOSED: 409,
  ATTEMPTS_EXHAUSTED: 409,
  QUESTION_SET_INCOMPLETE: 409,
  QUESTION_SET_INVALID: 409,
  ATTEMPT_NOT_READY_FOR_GRADING: 409,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  INVALID_ANSWER_PAYLOAD: 400,
  IDEMPOTENCY_KEY_REUSED: 409,
  IDEMPOTENCY_REQUEST_IN_PROGRESS: 409,
  INVALID_JSON: 400,
  RATE_LIMIT_EXCEEDED: 429, RATE_LIMIT_STORAGE_UNAVAILABLE: 503, RATE_LIMIT_PRINCIPAL_INVALID: 401,
  PAYLOAD_TOO_LARGE: 413
}[code] ?? 400);

/** Protected route adapter. Supply only verified authentication and service instances. */
export function createAttemptRouteHandler({ authenticationService, attemptService, transactionContext = null, rateLimiter = null }) {
  if (!authenticationService || !attemptService) throw new TypeError("authenticationService and attemptService are required.");
  return async function handleAttemptRoute(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const start = url.pathname.match(/^\/v1\/examinations\/([0-9a-f-]{36})\/attempts$/i);
    const answer = url.pathname.match(/^\/v1\/attempts\/([0-9a-f-]{36})\/answers\/([0-9a-f-]{36})$/i);
    const submit = url.pathname.match(/^\/v1\/attempts\/([0-9a-f-]{36})\/submit$/i);
    const grade = url.pathname.match(/^\/v1\/admin\/attempts\/([0-9a-f-]{36})\/grade$/i);
    if (!start && !answer && !submit && !grade) return false;

    const allowedMethod = start || submit || grade ? "POST" : "PUT";
    if (req.method !== allowedMethod) {
      res.setHeader?.("allow", allowedMethod);
      send(res, 405, { error: "METHOD_NOT_ALLOWED" });
      return true;
    }

    if (!isTrustedHost(req)) {
      send(res, 403, { error: "HOST_NOT_ALLOWED" });
      return true;
    }
    if (!isTrustedRequestOrigin(req)) {
      send(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
      return true;
    }
    try {
      const authenticated = typeof authenticationService.authenticateRequest === "function"
        ? await authenticationService.authenticateRequest(req)
        : { principal: await authenticationService.authenticateAuthorizationHeader(req.headers?.authorization) };
      if (authenticated.mustChangePassword) {
        send(res, 403, { error: "PASSWORD_CHANGE_REQUIRED" });
        return true;
      }
      if (authenticated.authLevel === "ENROLLMENT") {
        send(res, 403, { error: "MFA_ENROLLMENT_REQUIRED" });
        return true;
      }
      const principal = authenticated.principal;
      if (authenticated.sessionToken && authenticated.csrfToken) {
        const production = process.env.NODE_ENV === "production";
        res.setHeader?.("set-cookie", [buildSessionCookie(authenticated.sessionToken, { production, maxAgeSeconds: 30 * 60 }), buildCsrfCookie(authenticated.csrfToken, { production, maxAgeSeconds: 30 * 60 })]);
      }
      if (rateLimiter) {
        const consume = () => rateLimiter.consume({ principal, routeKey: start ? "attempt-start" : answer ? "attempt-answer" : submit ? "attempt-submit" : "attempt-grade" });
        const limit = transactionContext ? await transactionContext.run(principal, consume) : await consume();
        if (!limit.allowed) {
          res.setHeader?.("retry-after", String(limit.retryAfterSeconds));
          send(res, 429, { error: "RATE_LIMIT_EXCEEDED", retryAfterSeconds: limit.retryAfterSeconds });
          return true;
        }
      }
      const body = await readJson(req);
      let result;
      if (start) {
        result = transactionContext ? await transactionContext.run(principal, () => attemptService.start({ principal, examinationId: start[1] })) : await attemptService.start({ principal, examinationId: start[1] });
        send(res, 201, { data: result });
      } else if (answer) {
        const idempotencyKey = req.headers?.["idempotency-key"];
        if (typeof idempotencyKey !== "string" || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
          send(res, 400, { error: "IDEMPOTENCY_KEY_REQUIRED" });
          return true;
        }
        const selectedOptionKey = body.selectedOptionKey ?? null;
        if ((selectedOptionKey !== null && typeof selectedOptionKey !== "string") ||
            (body.flagged !== undefined && typeof body.flagged !== "boolean")) {
          send(res, 400, { error: "INVALID_ANSWER_PAYLOAD" });
          return true;
        }
        const save = () => attemptService.answer({
          principal, attemptId: answer[1], questionId: answer[2],
          selectedOptionKey, flagged: body.flagged === true,
          clientEventId: idempotencyKey
        });
        result = transactionContext ? await transactionContext.run(principal, save) : await save();
        send(res, 200, { data: result });
      } else if (submit) {
        result = transactionContext ? await transactionContext.run(principal, () => attemptService.submit({ principal, attemptId: submit[1] })) : await attemptService.submit({ principal, attemptId: submit[1] });
        send(res, 200, { data: { attemptId: result.attemptId, status: result.status, submittedAt: result.submittedAt } });
      } else {
        result = transactionContext ? await transactionContext.run(principal, () => attemptService.grade({ principal, attemptId: grade[1] })) : await attemptService.grade({ principal, attemptId: grade[1] });
        send(res, 200, { data: result });
      }
    } catch (error) {
      send(res, statusFor(error?.code), { error: error?.code ?? "REQUEST_FAILED" });
    }
    return true;
  };
}
