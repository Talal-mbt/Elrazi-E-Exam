import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";

function res() { return { status:0, body:"", writeHead(s){this.status=s;}, setHeader(){}, end(b){this.body=b;} }; }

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

test("student result endpoint is not exposed", async () => {
  const handler=createApiRouteHandler({
    authenticationService:{authenticateAuthorizationHeader:async()=>({type:"STUDENT",studentId:"s-1"})},
    attemptService:{},studentPortalService:{},questionService:{},examinationService:{},
    resultService:{adminResults:async()=>({})},identityReviewService:{}
  });
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/me/results",headers:{authorization:"Bearer student"}});
  assert.equal(await handler(req,res()),false);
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
