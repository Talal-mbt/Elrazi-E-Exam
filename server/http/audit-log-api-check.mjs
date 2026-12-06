import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";
function response(){return {status:0,body:"",headers:{},writeHead(status){this.status=status;},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};}
test("audit route passes authenticated principal and bounded query to service",async()=>{
 let received;
 const principal={type:"STAFF",staffId:"manager",assignments:[{isActive:true,permissions:["audit.read"],collegeId:"c1",departmentId:null}]};
 const handler=createApiRouteHandler({authenticationService:{authenticateRequest:async()=>({principal,authLevel:"MFA",mustChangePassword:false})},attemptService:{},studentPortalService:{},questionService:{},examinationService:{},resultService:{},identityReviewService:{},auditLogService:{list:async v=>(received=v,{items:[],limit:v.limit,offset:v.offset,hasMore:false})}});
 const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/admin/audit-events?eventCode=MFA&outcome=SUCCESS&limit=10&offset=5",headers:{cookie:"elrazi_session=valid"}});
 const res=response();await handler(req,res);
 assert.equal(res.status,200);assert.equal(received.principal.staffId,"manager");assert.equal(received.eventCode,"MFA");assert.equal(received.outcome,"SUCCESS");assert.equal(received.limit,10);assert.equal(received.offset,5);
});
