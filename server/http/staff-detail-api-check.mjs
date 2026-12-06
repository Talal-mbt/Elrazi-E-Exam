import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createApiRouteHandler } from "./api-routes.mjs";
function response(){return {status:0,body:"",headers:{},writeHead(status){this.status=status;},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};}
test("staff detail route passes authenticated principal and exact staff identifier",async()=>{
 let received;
 const id="11111111-1111-4111-8111-111111111111";
 const principal={type:"STAFF",staffId:"manager",assignments:[{isActive:true,permissions:["staff.read"],collegeId:"c1",departmentId:null}]};
 const handler=createApiRouteHandler({authenticationService:{authenticateRequest:async()=>({principal,authLevel:"MFA",mustChangePassword:false})},attemptService:{},studentPortalService:{},questionService:{},examinationService:{},resultService:{},identityReviewService:{},staffDirectoryService:{getDetail:async v=>(received=v,{staffId:id,assignments:[]})}});
 const req=Object.assign(Readable.from([]),{method:"GET",url:"/v1/admin/staff/"+id,headers:{cookie:"elrazi_session=valid"}});
 const res=response();await handler(req,res);
 assert.equal(res.status,200);assert.equal(received.principal.staffId,"manager");assert.equal(received.targetStaffId,id);
});
