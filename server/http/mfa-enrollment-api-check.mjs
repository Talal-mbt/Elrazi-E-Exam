import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";

function response() {
  return { status: 0, body: "", headers: {}, writeHead(status, headers) { this.status = status; this.headers = headers; }, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
}

const principal = { type: "STAFF", staffId: "staff-1", displayName: "Officer", assignments: [] };

function handlerFor(authenticationService, staffDirectoryService = null) {
  return createApiRouteHandler({
    authenticationService,
    attemptService: {},
    studentPortalService: {},
    questionService: {},
    examinationService: {},
    resultService: {},
    identityReviewService: {},
    staffDirectoryService
  });
}

test("restricted enrollment session can start MFA enrollment and receives no-cache setup data", async () => {
  let received;
  const authenticationService = {
    authenticateRequest: async () => ({ principal, authLevel: "ENROLLMENT", sessionId: "session-1", accountId: "account-1", mustChangePassword: false }),
    startMfaEnrollment: async (input) => { received = input; return { challengeToken: "opaque-challenge", secret: "JBSWY3DPEHPK3PXP", provisioningUri: "otpauth://totp/test", expiresAt: new Date().toISOString() }; }
  };
  const handler = handlerFor(authenticationService);
  const req = Object.assign(Readable.from([Buffer.from("{}")]), {
    method: "POST", url: "/v1/auth/mfa/enroll/start",
    headers: { cookie: "elrazi_session=valid", "x-csrf-token": "csrf" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.authLevel, "ENROLLMENT");
  assert.equal(received.accountId, "account-1");
  assert.equal(JSON.parse(res.body).data.challengeToken, "opaque-challenge");
});

test("restricted enrollment session cannot access administrative staff directory", async () => {
  let listed = false;
  const authenticationService = {
    authenticateRequest: async () => ({ principal, authLevel: "ENROLLMENT", sessionId: "session-1", accountId: "account-1", mustChangePassword: false })
  };
  const handler = handlerFor(authenticationService, { list: async () => { listed = true; return { items: [] }; } });
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/admin/staff", headers: { cookie: "elrazi_session=valid" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 403);
  assert.equal(JSON.parse(res.body).error, "MFA_ENROLLMENT_REQUIRED");
  assert.equal(listed, false);
});

test("MFA enrollment verification forwards only challenge, OTP and trusted session context", async () => {
  let received;
  const authenticationService = {
    authenticateRequest: async () => ({ principal, authLevel: "ENROLLMENT", sessionId: "session-1", accountId: "account-1", mustChangePassword: false }),
    verifyMfaEnrollment: async (input) => { received = input; return { enrolled: true, recoveryCodes: ["ONE-TIME"] }; }
  };
  const handler = handlerFor(authenticationService);
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ challengeToken: "challenge", code: "123456" }))]), {
    method: "POST", url: "/v1/auth/mfa/enroll/verify",
    headers: { cookie: "elrazi_session=valid", "x-csrf-token": "csrf", "x-request-id": "request-7" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.sessionId, "session-1");
  assert.equal(received.challengeToken, "challenge");
  assert.equal(received.code, "123456");
  assert.equal(received.requestId, "request-7");
  assert.deepEqual(JSON.parse(res.body).data.recoveryCodes, ["ONE-TIME"]);
});
