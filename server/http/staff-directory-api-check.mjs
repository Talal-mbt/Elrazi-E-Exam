import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";

function response() {
  return { status: 0, body: "", headers: {}, writeHead(status) { this.status = status; }, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
}

test("staff directory route passes authenticated principal and bounded filters to scoped service", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "manager-1", assignments: [{ isActive: true, permissions: ["staff.read"], collegeId: "college-1", departmentId: null }] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { list: async (input) => { received = input; return { items: [], limit: input.limit, offset: input.offset, hasMore: false }; } }
  });
  const req = Object.assign(Readable.from([]), { method: "GET", url: "/v1/admin/staff?search=doctor&status=ACTIVE&limit=10&offset=20", headers: { cookie: "elrazi_session=valid" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.principal.staffId, "manager-1");
  assert.equal(received.search, "doctor");
  assert.equal(received.status, "ACTIVE");
  assert.equal(received.limit, 10);
  assert.equal(received.offset, 20);
});

test("staff directory route fails closed when service is not configured", async () => {
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal: { type: "STAFF", staffId: "manager-1", assignments: [] }, mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([]), { method: "GET", url: "/v1/admin/staff", headers: { cookie: "elrazi_session=valid" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 503);
  assert.equal(JSON.parse(res.body).error, "STAFF_DIRECTORY_UNAVAILABLE");
});


test("staff role catalog route requires the authenticated service and returns catalog data", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "manager-1", assignments: [{ isActive: true, permissions: ["staff.roles.manage"] }] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { listAssignableRoles: async input => { received = input; return [{ roleCode: "EXAM_REVIEWER", permissions: ["exam.read"] }]; } }
  });
  const req = Object.assign(Readable.from([]), { method: "GET", url: "/v1/admin/staff/roles", headers: { cookie: "elrazi_session=valid" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.principal.staffId, "manager-1");
  assert.deepEqual(JSON.parse(res.body).data, [{ roleCode: "EXAM_REVIEWER", permissions: ["exam.read"] }]);
});


test("staff role assignment route passes verified principal, body scope and bounded request ID", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "manager-1", assignments: [] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { assignRole: async input => { received = input; return { assignmentId: "assignment-1", roleCode: "EXAM_REVIEWER" }; } }
  });
  const body = JSON.stringify({ roleCode: "EXAM_REVIEWER", collegeId: null, departmentId: null });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { method: "POST", url: "/v1/admin/staff/11111111-1111-4111-8111-111111111111/roles", headers: { cookie: "elrazi_session=valid", "x-request-id": "request-1" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.principal.staffId, "manager-1");
  assert.equal(received.roleCode, "EXAM_REVIEWER");
  assert.equal(received.requestId, "request-1");
});

test("staff role revocation route is a protected authenticated DELETE operation", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "manager-1", assignments: [] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { revokeRole: async input => { received = input; return { revoked: true }; } }
  });
  const req = Object.assign(Readable.from([Buffer.from("{}")]), { method: "DELETE", url: "/v1/admin/staff/11111111-1111-4111-8111-111111111111/roles/22222222-2222-4222-8222-222222222222", headers: { cookie: "elrazi_session=valid" } });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.targetStaffId, "11111111-1111-4111-8111-111111111111");
  assert.equal(received.assignmentId, "22222222-2222-4222-8222-222222222222");
});

test("staff identity invitation is an authenticated POST returning a one-time credential with 201", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { inviteAccount: async input => { received = input; return { accountId: "account-1", temporaryPassword: "one-time-secret" }; } }
  });
  const body = JSON.stringify({ loginIdentifier: "reviewer@elrazi.edu.sd" });
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    method: "POST", url: "/v1/admin/staff/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/invite",
    headers: { cookie: "elrazi_session=valid", origin: "http://localhost", host: "localhost", "x-request-id": "invite-request" }
  });
  const res = response();
  const previousOrigins = process.env.API_ALLOWED_ORIGINS;
  const previousHosts = process.env.API_ALLOWED_HOSTS;
  process.env.API_ALLOWED_ORIGINS = "http://localhost";
  process.env.API_ALLOWED_HOSTS = "localhost";
  try {
    await handler(req, res);
  } finally {
    if (previousOrigins === undefined) delete process.env.API_ALLOWED_ORIGINS;
    else process.env.API_ALLOWED_ORIGINS = previousOrigins;
    if (previousHosts === undefined) delete process.env.API_ALLOWED_HOSTS;
    else process.env.API_ALLOWED_HOSTS = previousHosts;
  }
  assert.equal(res.status, 201);
  assert.equal(received.targetStaffId, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  assert.equal(received.loginIdentifier, "reviewer@elrazi.edu.sd");
  assert.equal(received.requestId, "invite-request");
  assert.equal(JSON.parse(res.body).data.temporaryPassword, "one-time-secret");
});


test("staff account access changes require MFA and return the resulting state", async () => {
  let received;
  const principal = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [] };
  const handler = createApiRouteHandler({
    authenticationService: { authenticateRequest: async () => ({ principal, authLevel: "MFA", mustChangePassword: false }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    staffDirectoryService: { updateAccountAccess: async input => {
      received = input;
      return { staffId: input.targetStaffId, accountId: "account-2", status: "DISABLED", sessionsRevoked: 2 };
    } }
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action: "DISABLE" }))]), {
    method: "POST", url: "/v1/admin/staff/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/access",
    headers: { cookie: "elrazi_session=valid", "x-request-id": "access-request" }
  });
  const res = response();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.equal(received.action, "DISABLE");
  assert.equal(received.targetStaffId, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  assert.equal(received.requestId, "access-request");
  assert.equal(JSON.parse(res.body).data.sessionsRevoked, 2);
});

test("staff account access route refuses non-MFA sessions before invoking the service", async () => {
  for (const authLevel of ["PASSWORD", "ENROLLMENT"]) {
    let called = false;
    const principal = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [] };
    const handler = createApiRouteHandler({
      authenticationService: { authenticateRequest: async () => ({ principal, authLevel, mustChangePassword: false }) },
      attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
      staffDirectoryService: { updateAccountAccess: async () => { called = true; } }
    });
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action: "DISABLE" }))]), {
      method: "POST", url: "/v1/admin/staff/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/access",
      headers: { cookie: "elrazi_session=valid" }
    });
    const res = response();
    await handler(req, res);
    assert.equal(res.status, 403);
    assert.equal(JSON.parse(res.body).error, "MFA_REQUIRED");
    assert.equal(called, false);
  }
});
