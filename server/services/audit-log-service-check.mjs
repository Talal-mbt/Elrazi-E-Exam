import test from "node:test";
import assert from "node:assert/strict";
import { createAuditLogService } from "./audit-log-service.mjs";

const principal={staffId:"manager-1",assignments:[{isActive:true,collegeId:"college-1",departmentId:null,permissions:["audit.read"]}]};
test("audit service requires audit.read and authenticated staff",async()=>{
 const service=createAuditLogService({auditRepository:{async listScopedEvents(){return {items:[],hasMore:false};}}});
 await assert.rejects(service.list({principal:{staffId:"x",assignments:[]}}),{code:"FORBIDDEN"});
 await assert.rejects(service.list({principal:{staffId:null,assignments:[]}}),{code:"AUTHENTICATION_REQUIRED"});
});
test("audit service forwards only authorized scopes and returns safe event fields",async()=>{
 let input;
 const service=createAuditLogService({auditRepository:{async listScopedEvents(v){input=v;return {items:[{id:"e1",eventCode:"STAFF_MFA_ENROLLED",outcome:"SUCCESS",requestId:"req-1",createdAt:"2026-12-06T00:00:00Z",actorDisplayName:"Admin",targetDisplayName:"Staff",metadata:{secret:"never-return"}}],hasMore:true};}}});
 const result=await service.list({principal,eventCode:" MFA ",limit:10,offset:20});
 assert.deepEqual(input.scopes,[{collegeId:"college-1",departmentId:null}]);
 assert.equal(input.eventCode,"MFA");assert.equal(result.items[0].eventCode,"STAFF_MFA_ENROLLED");
 assert.equal("metadata" in result.items[0],false);assert.equal(result.hasMore,true);
});
test("audit service rejects invalid filters and pagination",async()=>{
 const service=createAuditLogService({auditRepository:{async listScopedEvents(){throw new Error("must not query");}}});
 await assert.rejects(service.list({principal,outcome:"UNKNOWN"}),{code:"INVALID_AUDIT_QUERY"});
 await assert.rejects(service.list({principal,offset:-1}),{code:"INVALID_AUDIT_QUERY"});
});
