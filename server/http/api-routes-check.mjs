import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";

function res() { return { status:0, body:"", headers:{}, writeHead(s){this.status=s;}, setHeader(name,value){this.headers[name]=value;}, end(b){this.body=b;} }; }

test("student profile route uses verified principal", async () => {
  let principalSeen;
  const handler=createApiRouteHandler({
    authenticationService:{authenticateAuthorizationHeader:async()=>({type:"STUDENT",studentId:"s-1"})},
    attemptService:{}, studentPortalService:{profile:async({principal})=>{principalSeen=principal;return {studentNumber:"E1"};},examinations:async()=>[]},
    questionService:{}, examinationService:{}, resultService:{adminResults:async()=>({})}, identityReviewService:{decide:async()=>({status:"APPROVED"})}
  });
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/me/academic-profile",headers:{authorization:"Bearer ok"}});
  const response=res();
  assert.equal(await handler(req,response),true);
  assert.equal(response.status,200);
  assert.equal(principalSeen.studentId,"s-1");
});

test("only the admin results route reaches the result service", async () => {
  let received;
  const handler=createApiRouteHandler({
    authenticationService:{authenticateAuthorizationHeader:async()=>({type:"STAFF",staffId:"staff-1",assignments:[]})},
    attemptService:{},studentPortalService:{},questionService:{},examinationService:{},
    resultService:{adminResults:async(input)=>{received=input;return {results:[]};}},
    identityReviewService:{}
  });
  const examId="00000000-0000-4000-8000-000000000002";
  const req=Object.assign(Readable.from([]),{method:"GET",url:`/v1/admin/examinations/${examId}/results`,headers:{authorization:"Bearer staff"}});
  const response=res();
  assert.equal(await handler(req,response),true);
  assert.equal(response.status,200);
  assert.equal(received.principal.staffId,"staff-1");
  assert.equal(received.examinationId,examId);
});

test("unknown endpoint is left to outer server", async () => {
  const handler=createApiRouteHandler({authenticationService:{},attemptService:{},studentPortalService:{},questionService:{},examinationService:{},resultService:{},identityReviewService:{}});
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/unknown",headers:{}});
  assert.equal(await handler(req,res()),false);
});

test("identity review decision route uses authenticated reviewer principal", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ staffId: "reviewer-1", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {},
    resultService: {},
    identityReviewService: { decide: async (input) => { received = input; return { status: "APPROVED" }; } }
  });
  const caseId = "00000000-0000-4000-8000-000000000003";
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ expectedStatus: "IN_REVIEW", nextStatus: "APPROVED", studentId: "student-1" }))]), {
    method: "POST", url: `/v1/admin/identity-cases/${caseId}/decision`,
    headers: { authorization: "Bearer reviewer" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "reviewer-1");
  assert.equal(received.caseId, caseId);
  assert.equal(received.studentId, "student-1");
});

test("question bank listing is routed through the authenticated admin service", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ staffId: "staff-2", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, examinationService: {},
    questionService: { list: async (input) => { received = input; return { total: 0, items: [] }; } },
    resultService: {}, identityReviewService: {}
  });
  const courseId = "00000000-0000-4000-8000-000000000004";
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: `/v1/admin/courses/${courseId}/questions?limit=25&offset=50`,
    headers: { authorization: "Bearer staff" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "staff-2");
  assert.equal(received.courseId, courseId);
  assert.equal(received.limit, 25);
  assert.equal(received.offset, 50);
});

test("authenticated administrative API executes inside the transaction context", async () => {
  let entered = false;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "staff-1", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, examinationService: {},
    questionService: { list: async () => { assert.equal(entered, true); return { total: 0, items: [] }; } },
    resultService: {}, identityReviewService: {},
    transactionContext: { run: async (_principal, operation) => { entered = true; try { return await operation(); } finally { entered = false; } } }
  });
  const courseId = "00000000-0000-4000-8000-000000000004";
  const req = Object.assign(Readable.from([]), { method: "GET", url: `/v1/admin/courses/${courseId}/questions`, headers: { authorization: "Bearer staff" } });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
});

test("question draft update and retirement are routed through scoped services", async () => {
  const seen = [];
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ staffId: "staff-1", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    questionService: {
      updateDraft: async (input) => { seen.push({ type: "update", input }); return { id: input.questionId, status: "DRAFT" }; },
      retire: async (input) => { seen.push({ type: "retire", input }); return { id: input.questionId, status: "RETIRED" }; }
    }
  });
  const id = "00000000-0000-4000-8000-000000000005";
  const updateReq = Object.assign(Readable.from([Buffer.from(JSON.stringify({ questionText: "Valid question body", options: [], reason: "typo fix" }))]), {
    method: "PUT", url: `/v1/admin/questions/${id}`, headers: { authorization: "Bearer staff" }
  });
  const updateRes = res();
  await handler(updateReq, updateRes);
  assert.equal(updateRes.status, 200);
  assert.equal(seen[0].type, "update");
  assert.equal(seen[0].input.reason, "typo fix");

  const retireReq = Object.assign(Readable.from([Buffer.from(JSON.stringify({ reason: "Outdated reference" }))]), {
    method: "POST", url: `/v1/admin/questions/${id}/retire`, headers: { authorization: "Bearer staff" }
  });
  const retireRes = res();
  await handler(retireReq, retireRes);
  assert.equal(retireRes.status, 200);
  assert.equal(seen[1].type, "retire");
  assert.equal(seen[1].input.reason, "Outdated reference");
});

test("administrative write routes reject an untrusted browser Origin before authentication", async () => {
  let authenticated = false;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => { authenticated = true; return { staffId: "staff-1", assignments: [] }; } },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([Buffer.from("{}")]), {
    method: "POST", url: "/v1/admin/examinations",
    headers: { authorization: "Bearer staff", origin: "https://attacker.example", "sec-fetch-site": "cross-site" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error, "ORIGIN_NOT_ALLOWED");
  assert.equal(authenticated, false);
});

test("administrative API returns 429 and Retry-After when shared actor quota is exhausted", async () => {
  let serviceCalled = false;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "00000000-0000-4000-8000-000000000001", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: { create: async () => { serviceCalled = true; } }, resultService: {}, identityReviewService: {},
    rateLimiter: { consume: async () => ({ allowed: false, retryAfterSeconds: 17 }) }
  });
  const req = Object.assign(Readable.from([Buffer.from("{}")]), {
    method: "POST", url: "/v1/admin/examinations", headers: { authorization: "Bearer staff" }
  });
  const response = res();
  response.setHeader = function(name, value) { this.headers ??= {}; this.headers[name] = value; };
  await handler(req, response);
  assert.equal(response.status, 429);
  assert.equal(response.headers["retry-after"], "17");
  assert.equal(JSON.parse(response.body).error, "RATE_LIMIT_EXCEEDED");
  assert.equal(serviceCalled, false);
});

test("admin course offering and scoped examination catalogues use authenticated services", async () => {
  const seen = [];
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "staff-1", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {},
    examinationService: {
      listOfferings: async ({ principal }) => { seen.push(["offerings", principal.staffId]); return []; },
      listForOffering: async ({ principal, courseOfferingId }) => { seen.push(["exams", principal.staffId, courseOfferingId]); return []; }
    },
    resultService: {}, identityReviewService: {}
  });
  const offeringId = "00000000-0000-4000-8000-000000000006";
  for (const [url, expected] of [["/v1/admin/course-offerings", "offerings"], ["/v1/admin/course-offerings/" + offeringId + "/examinations", "exams"]]) {
    const req = Object.assign(Readable.from([]), { method: "GET", url, headers: { authorization: "Bearer staff" } });
    const response = res();
    await handler(req, response);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body).data, []);
    assert.equal(seen.at(-1)[0], expected);
    assert.equal(seen.at(-1)[1], "staff-1");
  }
  assert.equal(seen[1][2], offeringId);
});

test("inactive or unlinked university accounts return HTTP 403", async () => {
  const handler = createApiRouteHandler({
    authenticationService: {
      authenticateAuthorizationHeader: async () => {
        throw Object.assign(new Error("ACCOUNT_INACTIVE_OR_UNLINKED"), { code: "ACCOUNT_INACTIVE_OR_UNLINKED" });
      }
    },
    attemptService: {}, studentPortalService: { profile: async () => ({}) },
    questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/me/academic-profile", headers: { authorization: "Bearer unlinked" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error, "ACCOUNT_INACTIVE_OR_UNLINKED");
});

test("local login issues HttpOnly session and readable CSRF cookies without returning raw tokens", async () => {
  const sessionToken = "A".repeat(43);
  const csrfToken = "B".repeat(43);
  const handler = createApiRouteHandler({
    authenticationService: {
      login: async () => ({
        sessionToken, csrfToken, principal: { type: "STUDENT", studentId: "student-1" },
        authLevel: "PASSWORD", mustChangePassword: true,
        idleExpiresAt: "2026-12-05T22:00:00.000Z", absoluteExpiresAt: "2026-12-06T09:00:00.000Z"
      })
    },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    preAuthRateLimiter: { consume: async ({ identifier, request }) => {
      assert.equal(identifier, "student-1");
      assert.equal(request.socket.remoteAddress, "203.0.113.9");
      return { allowed: true, retryAfterSeconds: 0 };
    } }
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ identifier: "student-1", password: "temporary-password" }))]), {
    method: "POST", url: "/v1/auth/login", headers: {}, socket: { remoteAddress: "203.0.113.9" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).data.mustChangePassword, true);
  assert.equal(response.body.includes(sessionToken), false);
  assert.equal(response.headers["set-cookie"].length, 2);
  assert.match(response.headers["set-cookie"][0], /HttpOnly/);
  assert.match(response.headers["set-cookie"][1], /elrazi_csrf=/);
});

test("local password-change endpoint is reachable with an authenticated session", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: {
      authenticateRequest: async () => ({ principal: { type: "STUDENT", studentId: "student-1" }, sessionId: "session-1", mustChangePassword: true }),
      changePassword: async (input) => { received = input; return { changed: true, mustChangePassword: false }; }
    },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ currentPassword: "temporary-password", newPassword: "new-strong-password" }))]), {
    method: "POST", url: "/v1/auth/password", headers: {}
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.sessionId, "session-1");
  assert.equal(received.currentPassword, "temporary-password");
  assert.equal(received.newPassword, "new-strong-password");
});

test("local session endpoint returns identity state without exposing session credentials", async () => {
  const sessionToken = "C".repeat(43);
  const handler = createApiRouteHandler({
    authenticationService: {
      authenticateRequest: async () => ({
        principal: { type: "STUDENT", studentId: "student-2" }, authLevel: "PASSWORD",
        sessionToken, csrfToken: "D".repeat(43), mustChangePassword: false
      })
    },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([]), { method: "GET", url: "/v1/auth/session", headers: {} });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).data.principal.studentId, "student-2");
  assert.equal(response.body.includes(sessionToken), false);
  assert.equal(response.headers["set-cookie"].length, 2);
});


test("identity review queue endpoint delegates scoped pagination to the authorized service", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "staff-queue", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {},
    identityReviewService: {
      listCases: async (input) => { received = input; return { items: [], limit: input.limit, offset: input.offset, hasMore: false }; },
      decide: async () => ({})
    }
  });
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/admin/identity-cases?limit=10&offset=20",
    headers: { authorization: "Bearer reviewer" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "staff-queue");
  assert.equal(received.limit, 10);
  assert.equal(received.offset, 20);
  assert.deepEqual(JSON.parse(response.body).data.items, []);
});


test("admin student directory endpoint delegates authenticated filters to scoped service", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "staff-directory", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    studentAdminService: { list: async (input) => { received = input; return { items: [], limit: input.limit, offset: input.offset, hasMore: false }; } }
  });
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/admin/students?search=ELZ-10&status=ACTIVE&limit=10&offset=20",
    headers: { authorization: "Bearer staff" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "staff-directory");
  assert.equal(received.search, "ELZ-10");
  assert.equal(received.status, "ACTIVE");
  assert.equal(received.limit, 10);
  assert.equal(received.offset, 20);
});

test("student record endpoint delegates to the scoped detail service", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({
      type: "STAFF", staffId: "staff-detail", assignments: []
    }) },
    attemptService: {}, studentPortalService: {}, questionService: {},
    examinationService: {}, resultService: {}, identityReviewService: {},
    studentAdminService: {
      async list() { return { items: [], hasMore: false }; },
      async getRecord(input) { received = input; return { studentId: input.studentId, studentNumber: "ELZ-1001", registrations: [], events: [] }; }
    }
  });
  const studentId = "00000000-0000-0000-0000-000000000001";
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/admin/students/" + studentId,
    headers: { authorization: "Bearer staff" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "staff-detail");
  assert.equal(received.studentId, studentId);
  assert.equal(JSON.parse(response.body).data.studentNumber, "ELZ-1001");
});

test("exam close, batch grading and result publication routes delegate to authorized services", async () => {
  const calls = [];
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({
      type: "STAFF", staffId: "staff-ops", assignments: []
    }) },
    attemptService: {}, studentPortalService: {}, questionService: {},
    examinationService: {
      async close(input) { calls.push(["close", input]); return { status: "CLOSED" }; }
    },
    resultService: {
      async gradePending(input) { calls.push(["grade", input]); return { graded: 3, remaining: 0 }; },
      async publish(input) { calls.push(["publish", input]); return { alreadyPublished: false }; }
    },
    identityReviewService: {}
  });
  const examId = "00000000-0000-0000-0000-000000000001";
  for (const [path, expected] of [
    ["/v1/admin/examinations/" + examId + "/close", "close"],
    ["/v1/admin/examinations/" + examId + "/grade-pending", "grade"],
    ["/v1/admin/examinations/" + examId + "/publish-results", "publish"]
  ]) {
    const req = Object.assign(Readable.from([Buffer.from("{}")]), {
      method: "POST", url: path,
      headers: { authorization: "Bearer staff" }
    });
    const response = res();
    await handler(req, response);
    assert.equal(response.status, 200);
    assert.equal(calls.at(-1)[0], expected);
    assert.equal(calls.at(-1)[1].principal.staffId, "staff-ops");
    assert.equal(calls.at(-1)[1].examinationId, examId);
  }
});

test("student published results route delegates the verified student principal", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({
      type: "STUDENT", studentId: "student-owned"
    }) },
    attemptService: {}, studentPortalService: { profile: async () => ({}), examinations: async () => [] },
    questionService: {}, examinationService: {}, identityReviewService: {},
    resultService: { async studentResults(input) { received = input; return [{ grade: "A" }]; } }
  });
  const req = Object.assign(Readable.from([]), {
    method: "GET", url: "/v1/me/results", headers: { authorization: "Bearer student" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.studentId, "student-owned");
  assert.deepEqual(JSON.parse(response.body).data, [{ grade: "A" }]);
});

test("question bulk import route enforces authenticated service delegation and returns 201", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({
      type: "STAFF", staffId: "question-author", assignments: []
    }) },
    attemptService: {}, studentPortalService: {}, examinationService: {},
    questionService: {
      async bulkCreateDrafts(input) { received = input; return { batchId: "batch-1", importedRows: input.drafts.length }; }
    },
    resultService: {}, identityReviewService: {}
  });
  const courseId = "00000000-0000-0000-0000-000000000001";
  const payload = { sourceFilename: "questions.csv", drafts: [{ questionText: "Question?", options: [], correctOptionKey: "A" }] };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
    method: "POST", url: "/v1/admin/courses/" + courseId + "/questions/bulk-import",
    headers: { authorization: "Bearer staff" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 201);
  assert.equal(received.principal.staffId, "question-author");
  assert.equal(received.courseId, courseId);
  assert.equal(received.sourceFilename, "questions.csv");
  assert.equal(JSON.parse(response.body).data.importedRows, 1);
});

test("student lifecycle API route delegates an authenticated staff command", async () => {
  let received;
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STAFF", staffId: "staff-lifecycle", assignments: [] }) },
    attemptService: {}, studentPortalService: {}, questionService: {},
    examinationService: {}, resultService: {}, identityReviewService: {},
    studentAdminService: { async recordLifecycleEvent(input) { received = input; return { eventType: input.eventType, academicStatus: "SUSPENDED" }; } }
  });
  const studentId = "00000000-0000-0000-0000-000000000001";
  const payload = { eventType: "FROZEN", effectiveOn: "2026-12-06", reasonCode: "APPROVED_LEAVE", reason: "Approved leave of absence" };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
    method: "POST", url: "/v1/admin/students/" + studentId + "/lifecycle", headers: { authorization: "Bearer staff" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 200);
  assert.equal(received.principal.staffId, "staff-lifecycle");
  assert.equal(received.studentId, studentId);
  assert.equal(received.eventType, "FROZEN");
  assert.equal(received.reason, payload.reason);
});


test("login quota is consumed before password verification and exhausted requests never reach authentication", async () => {
  let loginCalled = false, serviceActor;
  const handler = createApiRouteHandler({
    authenticationService: { login: async () => { loginCalled = true; return {}; } },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {},
    transactionContext: { run: async (principal, operation) => { serviceActor = principal; return operation(); } },
    preAuthRateLimiter: { consume: async ({ identifier, request }) => {
      assert.equal(identifier, "blocked-user");
      assert.equal(request.socket.remoteAddress, "198.51.100.10");
      return { allowed: false, retryAfterSeconds: 313 };
    } }
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ identifier: "blocked-user", password: "bad" }))]), {
    method: "POST", url: "/v1/auth/login", headers: {}, socket: { remoteAddress: "198.51.100.10" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 429);
  assert.equal(response.headers["retry-after"], "313");
  assert.equal(JSON.parse(response.body).error, "RATE_LIMIT_EXCEEDED");
  assert.equal(loginCalled, false);
  assert.deepEqual(serviceActor, { type: "SERVICE" });
});

test("login fails closed with 503 when the pre-authentication limiter is not configured", async () => {
  let loginCalled = false;
  const handler = createApiRouteHandler({
    authenticationService: { login: async () => { loginCalled = true; return {}; } },
    attemptService: {}, studentPortalService: {}, questionService: {}, examinationService: {}, resultService: {}, identityReviewService: {}
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ identifier: "student-1", password: "bad" }))]), {
    method: "POST", url: "/v1/auth/login", headers: {}, socket: { remoteAddress: "198.51.100.11" }
  });
  const response = res();
  await handler(req, response);
  assert.equal(response.status, 503);
  assert.equal(JSON.parse(response.body).error, "PRE_AUTH_RATE_LIMIT_UNAVAILABLE");
  assert.equal(loginCalled, false);
});
