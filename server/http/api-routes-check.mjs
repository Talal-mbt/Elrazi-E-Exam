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
    questionService:{}, examinationService:{}, resultService:{studentResults:async()=>[],publish:async()=>({})}
  });
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/me/academic-profile",headers:{authorization:"Bearer ok"}});
  const response=res();
  assert.equal(await handler(req,response),true);
  assert.equal(response.status,200);
  assert.equal(principalSeen.studentId,"s-1");
});

test("unknown endpoint is left to outer server", async () => {
  const handler=createApiRouteHandler({authenticationService:{},attemptService:{},studentPortalService:{},questionService:{},examinationService:{},resultService:{}});
  const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/unknown",headers:{}});
  assert.equal(await handler(req,res()),false);
});
