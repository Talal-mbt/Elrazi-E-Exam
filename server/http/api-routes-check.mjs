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
    questionService:{}, examinationService:{}, resultService:{studentResults:async()=>[],publish:async()=>{}}, identityReviewService:{decide:async()=>({status:"APPROVED"})}
  });
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/me/academic-profile",headers:{authorization:"Bearer ok"}});
  const response=res();
  assert.equal(await handler(req,response),true);
  assert.equal(response.status,200);
  assert.equal(principalSeen.studentId,"s-1");
});

test("unknown endpoint is left to outer server", async () => {
  const handler=createApiRouteHandler({authenticationService:{},attemptService:{},studentPortalService:{},questionService:{},examinationService:{},resultService:{},identityReviewService:{}});
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/unknown",headers:{}});
  assert.equal(await handler(req,res()),false);
});

test("result endpoints use the authenticated principal", async () => {
  const calls = [];
  const handler = createApiRouteHandler({
    authenticationService: { authenticateAuthorizationHeader: async () => ({ type: "STUDENT", studentId: "s-1", staffId: "staff-1", assignments: [] }) },
    attemptService: {}, studentPortalService: { profile: async () => ({}), examinations: async () => [] },
    questionService: {}, examinationService: {},
    identityReviewService: { decide: async () => ({}) },
    resultService: {
      studentResults: async ({ principal }) => { calls.push(["read", principal.studentId]); return [{ grade: "A" }]; },
      publish: async ({ principal, examinationId }) => { calls.push(["publish", principal.staffId, examinationId]); return { is_active: true }; }
    }
  });
  const get = Object.assign(Readable.from([]), { method: "GET", url: "/v1/me/results", headers: { authorization: "Bearer student" } });
  const getResponse = res();
  await handler(get, getResponse);
  assert.equal(getResponse.status, 200);
  assert.deepEqual(calls[0], ["read", "s-1"]);
  const examId = "00000000-0000-4000-8000-000000000002";
  const post = Object.assign(Readable.from([]), { method: "POST", url: `/v1/admin/examinations/${examId}/publish-results`, headers: { authorization: "Bearer staff" } });
  const postResponse = res();
  await handler(post, postResponse);
  assert.equal(postResponse.status, 200);
  assert.deepEqual(calls[1], ["publish", "staff-1", examId]);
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
