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
