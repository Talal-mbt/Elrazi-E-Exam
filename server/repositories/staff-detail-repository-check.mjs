import test from "node:test";
import assert from "node:assert/strict";
import { createStaffRepository } from "./staff-repository.mjs";
test("staff detail returns only role assignments inside caller scope",async()=>{
 let query;
 const repository=createStaffRepository({async query(sql,values){query={sql,values};return {rows:[{staff_id:"11111111-1111-4111-8111-111111111111",display_name:"Scoped Staff",email:"staff@example.test",is_active:true,account_status:"ACTIVE",mfa_enabled:true,assignments:[{assignmentId:"assignment-1",roleCode:"EXAM_COORDINATOR",collegeId:"c1",departmentId:null,permissions:["exam.monitor"]}]}]};}});
 const id="11111111-1111-4111-8111-111111111111";
 const result=await repository.getScopedStaffDetail({staffId:"manager",targetStaffId:id,scopes:[{collegeId:"c1",departmentId:null}]});
 assert.equal(query.values[0],id);assert.deepEqual(JSON.parse(query.values[1]),[{collegeId:"c1",departmentId:null}]);
 assert.match(query.sql,/sra\.college_id/);assert.match(query.sql,/revoked_at IS NULL/);
 assert.equal(result.assignments[0].roleCode,"EXAM_COORDINATOR");assert.equal(result.assignments[0].assignmentId,"assignment-1");
 assert.doesNotMatch(query.sql,/password_hash|mfa_secret_ciphertext|recovery_hashes|token_hash/i);
});
test("staff detail repository rejects malformed identifiers and empty scopes",async()=>{
 const repository=createStaffRepository({async query(){throw new Error("must not query");}});
 await assert.rejects(repository.getScopedStaffDetail({staffId:"m",targetStaffId:"bad",scopes:[{collegeId:"c1"}]}),/Invalid scoped staff detail query/);
 await assert.rejects(repository.getScopedStaffDetail({staffId:"m",targetStaffId:"11111111-1111-4111-8111-111111111111",scopes:[]}),/Invalid scoped staff detail query/);
});
