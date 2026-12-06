import test from "node:test";
import assert from "node:assert/strict";
import { createAuditRepository } from "./audit-repository.mjs";
test("audit repository scopes by target staff assignment and selects no sensitive metadata",async()=>{
 let query;
 const repo=createAuditRepository({async query(sql,values){query={sql,values};return {rows:[{id:"e1",event_code:"STAFF_MFA_ENROLLED",outcome:"SUCCESS",request_id:"r1",created_at:new Date(),actor_display_name:"Admin",target_display_name:"Staff",total_count:2}]};}});
 const result=await repo.listScopedEvents({staffId:"manager",scopes:[{collegeId:"c1",departmentId:null}],eventCode:"MFA",limit:1,offset:0});
 assert.deepEqual(JSON.parse(query.values[0]),[{collegeId:"c1",departmentId:null}]);
 assert.match(query.sql,/target_scope\.revoked_at IS NULL/);
 assert.match(query.sql,/target_account\.staff_id/);
 assert.equal(result.hasMore,true);assert.equal(result.items[0].eventCode,"STAFF_MFA_ENROLLED");
 assert.doesNotMatch(query.sql,/password_hash|mfa_secret_ciphertext|token_hash|metadata/i);
});
test("audit repository rejects empty scope and unsafe page size",async()=>{
 const repo=createAuditRepository({async query(){throw new Error("must not query");}});
 await assert.rejects(repo.listScopedEvents({staffId:"m",scopes:[]}),/Invalid scoped audit query/);
 await assert.rejects(repo.listScopedEvents({staffId:"m",scopes:[{collegeId:"c1"}],limit:1000}),/Invalid scoped audit query/);
});
