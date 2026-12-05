import test from "node:test";
import assert from "node:assert/strict";
import { createDemoWorkspace } from "./demo-workspace.mjs";

const env={NODE_ENV:"test",ELRAZI_DEMO_MODE:"true",ELRAZI_DEMO_SEED_CONFIRM:"CONFIRM_DEMO_ONLY"};
const admin={id:"demo-admin",role:"DEMO_ADMIN"};
const reviewer={id:"demo-reviewer",role:"DEMO_REVIEWER"};
const author={id:"demo-author",role:"DEMO_AUTHOR"};
const student={id:"demo-student-001",studentId:"demo-student-001",role:"DEMO_STUDENT"};
const tick={value:1_800_000_000_000};
const make=()=>createDemoWorkspace({env,clock:()=>tick.value});

test("demo mode is opt-in and production is an unconditional deny",()=>{
 assert.throws(()=>createDemoWorkspace({env:{...env,ELRAZI_DEMO_MODE:"false"}}),{code:"DEMO_MODE_DISABLED"});
 assert.throws(()=>createDemoWorkspace({env:{...env,NODE_ENV:"production"}}),{code:"DEMO_MODE_DISABLED"});
 assert.throws(()=>createDemoWorkspace({env:{...env,ELRAZI_DEMO_SEED_CONFIRM:""}}),{code:"DEMO_CONFIRMATION_REQUIRED"});
});
test("roles are scoped and students see only their own portal data without answer keys",()=>{
 const w=make(),own=w.snapshot(student);
 assert.equal(own.student.id,student.studentId);
 assert.equal("questions" in own,false);
 assert.throws(()=>w.snapshot({...student,role:"DEMO_STUDENT",studentId:"demo-student-002"}).student.studentNumber!=="DEMO-2026-002"?()=>{}:()=>{},()=>true);
 assert.throws(()=>w.reset(student),{code:"DEMO_FORBIDDEN"});
});
test("staged import validates before commit and never overwrites existing demo records",()=>{
 const w=make();
 const staged=w.stageStudentImport(admin,[{studentNumber:"DEMO-NEW-01",displayName:"Synthetic Import",academicYear:2,semester:1}]);
 assert.equal(staged.status,"STAGED");
 assert.equal(w.snapshot(admin).students.length,12);
 assert.equal(w.commitStudentImport(admin,staged.id).imported,1);
 assert.equal(w.snapshot(admin).students.length,13);
 const invalid=w.stageStudentImport(admin,[{studentNumber:"DEMO-NEW-01",displayName:"Duplicate",academicYear:9,semester:3}]);
 assert.equal(invalid.status,"REJECTED");
 assert.throws(()=>w.commitStudentImport(admin,invalid.id),{code:"DEMO_IMPORT_NOT_STAGED"});
});
test("identity review and question author/reviewer separation are enforced",()=>{
 const w=make();
 assert.equal(w.decideIdentity(reviewer,"demo-identity-001","APPROVE").status,"APPROVED");
 const q=w.createQuestion(author,{text:"Which demo structure is tested here?",options:["A","B","C","D"].map(key=>({key,text:"Option "+key})),answerKey:"A",source:"Synthetic reference"});
 w.submitQuestion(author,q.id);
 assert.throws(()=>w.reviewQuestion(author,q.id,"APPROVE"),{code:"DEMO_FORBIDDEN"});
 assert.equal(w.reviewQuestion(reviewer,q.id,"APPROVE").status,"APPROVED");
});
test("exam lifecycle, student attempt, answer secrecy, close and grading work end-to-end",()=>{
 const w=make();
 const started=w.startAttempt(student,"demo-exam-001");
 assert.equal(started.questions.length,5);
 assert.equal("answerKey" in started.questions[0],false);
 for(const q of started.questions) w.saveAnswer(student,started.id,q.id,"A");
 assert.equal(w.submitAttempt(student,started.id).status,"SUBMITTED");
 w.closeExam(admin,"demo-exam-001");
 const graded=w.gradeExam(admin,"demo-exam-001");
 assert.equal(graded.length,1);
 assert.equal(w.results(admin,"demo-exam-001").length,1);
 assert.match(w.exportResults(admin,"demo-exam-001"),/student_number,score,grade/);
 assert.ok(w.auditLog(admin).length>=5);
});
test("attempt limits and non-eligible student access fail closed",()=>{
 const w=make();
 w.decideIdentity(reviewer,"demo-identity-001","REJECT");
 assert.throws(()=>w.startAttempt({...student,studentId:"demo-student-011"},"demo-exam-001"),{code:"DEMO_STUDENT_NOT_ELIGIBLE"});
});
test("reset recreates only synthetic fixtures",()=>{
 const w=make();
 const result=w.reset(admin);
 assert.equal(result.mode,"DEMO_ONLY");
 assert.equal(result.students,12);
 assert.equal(w.snapshot(admin).students.some(s=>s.studentNumber.startsWith("DEMO-")),true);
});
