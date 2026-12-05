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
