import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createAttemptRouteHandler } from "./attempt-routes.mjs";

function response() {
  return {
    headers: {}, status: 0, body: "",
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; }
  };
}

test("attempt start requires authentication and returns service result", async () => {
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "s1" }) },
    attemptService: { start: async ({ principal, examinationId }) => ({ id: "a1", studentId: principal.studentId, examinationId, questions: [{ id: "q1", options: [] }] }) }
  });
  const req = Object.assign(Readable.from([]), { method: "POST", url: "/v1/examinations/00000000-0000-4000-8000-000000000001/attempts", headers: { authorization: "Bearer valid" } });
  const res = response();
  assert.equal(await handler(req, res), true);
  assert.equal(res.status, 201);
  assert.equal(JSON.parse(res.body).data.studentId, "s1");
});

test("unknown route is not claimed by attempt router", async () => {
  const handler = createAttemptRouteHandler({ authenticationService: {}, attemptService: {} });
  const req = Object.assign(Readable.from([]), { method: "GET", url: "/v1/me/profile", headers: {} });
  assert.equal(await handler(req, response()), false);
});

test("attempt start executes inside the authenticated transaction context", async () => {
  let entered = false;
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "student-1" }) },
    attemptService: { start: async () => { assert.equal(entered, true); return { id: "attempt-1" }; } },
    transactionContext: { run: async (_principal, operation) => { entered = true; try { return await operation(); } finally { entered = false; } } }
  });
  const req = Object.assign(Readable.from([]), { method: "POST", url: "/v1/examinations/00000000-0000-4000-8000-000000000001/attempts", headers: { authorization: "Bearer student" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 201);
});

test("exam attempt write routes reject cross-site browser requests", async () => {
  let called = false;
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "student-1" }) },
    attemptService: { start: async () => { called = true; return { id: "attempt-1" }; } }
  });
  const req = Object.assign(Readable.from([]), {
    method: "POST", url: "/v1/examinations/00000000-0000-4000-8000-000000000001/attempts",
    headers: { authorization: "Bearer student", origin: "https://attacker.example", "sec-fetch-site": "cross-site" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 403);
  assert.equal(JSON.parse(res.body).error, "ORIGIN_NOT_ALLOWED");
  assert.equal(called, false);
});

test("attempt answer route rejects malformed answer and flag payload types", async () => {
  let called = false;
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "student-1" }) },
    attemptService: { answer: async () => { called = true; return {}; } }
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ selectedOptionKey: 4, flagged: "yes" }))]), {
    method: "PUT",
    url: "/v1/attempts/00000000-0000-4000-8000-000000000001/answers/00000000-0000-4000-8000-000000000002",
    headers: { authorization: "Bearer student", "idempotency-key": "invalid-payload-event-001" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 400);
  assert.equal(JSON.parse(res.body).error, "INVALID_ANSWER_PAYLOAD");
  assert.equal(called, false);
});

test("exam start returns 429 when the shared student quota is exhausted", async () => {
  let startCalled = false;
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "00000000-0000-4000-8000-000000000001" }) },
    attemptService: { start: async () => { startCalled = true; return {}; } },
    rateLimiter: { consume: async ({ routeKey }) => { assert.equal(routeKey, "attempt-start"); return { allowed: false, retryAfterSeconds: 9 }; } }
  });
  const req = Object.assign(Readable.from([]), {
    method: "POST", url: "/v1/examinations/00000000-0000-4000-8000-000000000001/attempts",
    headers: { authorization: "Bearer student" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 429);
  assert.equal(JSON.parse(res.body).error, "RATE_LIMIT_EXCEEDED");
  assert.equal(startCalled, false);
});


test("restricted staff enrollment sessions cannot start or mutate exam attempts", async () => {
  let called = false;
  const handler = createAttemptRouteHandler({
    authenticationService: { authenticateRequest: async () => ({
      principal: { type: "STAFF", staffId: "staff-1", assignments: [] },
      authLevel: "ENROLLMENT", mustChangePassword: false
    }) },
    attemptService: { start: async () => { called = true; return {}; } }
  });
  const req = Object.assign(Readable.from([Buffer.from("{}")]), {
    method: "POST",
    url: "/v1/examinations/00000000-0000-4000-8000-000000000001/attempts",
    headers: { cookie: "elrazi_session=valid", "x-csrf-token": "csrf" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 403);
  assert.equal(JSON.parse(res.body).error, "MFA_ENROLLMENT_REQUIRED");
  assert.equal(called, false);
});
