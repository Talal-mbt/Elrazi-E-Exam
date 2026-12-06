import test from "node:test";
import assert from "node:assert/strict";
import { createStaffDirectoryService } from "./staff-directory-service.mjs";
const id="11111111-1111-4111-8111-111111111111";
const principal={staffId:"manager",assignments:[{isActive:true,permissions:["staff.read"],collegeId:"c1",departmentId:null}]};
test("staff detail requires staff.read and returns only safe scoped assignments",async()=>{
 let input;
 const service=createStaffDirectoryService({staffRepository:{async getScopedStaffDetail(v){input=v;return {staffId:id,displayName:"Staff",email:null,isActive:true,accountStatus:"ACTIVE",mfaEnabled:true,assignments:[{roleCode:"EXAM_COORDINATOR",collegeId:"c1",departmentId:null,permissions:["exam.monitor"],passwordHash:"never"}]};},async listScopedStaff(){return {items:[],hasMore:false};}}});
 const result=await service.getDetail({principal,targetStaffId:id});
 assert.equal(input.targetStaffId,id);assert.deepEqual(input.scopes,[{collegeId:"c1",departmentId:null}]);
 assert.equal(result.assignments[0].roleCode,"EXAM_COORDINATOR");assert.equal("passwordHash" in result.assignments[0],false);
 await assert.rejects(service.getDetail({principal:{staffId:"x",assignments:[]},targetStaffId:id}),{code:"FORBIDDEN"});
 await assert.rejects(service.getDetail({principal,targetStaffId:"bad"}),{code:"INVALID_STAFF_ID"});
});
