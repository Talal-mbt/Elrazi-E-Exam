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
 assert.throws(()=>w.questionCatalog(student),{code:"DEMO_FORBIDDEN"});
 assert.equal(w.questionCatalog(author).every(q=>!("answerKey" in q)&&!("explanation" in q)),true);
 assert.throws(()=>w.monitorExam(student,"demo-exam-001"),{code:"DEMO_FORBIDDEN"});
 assert.equal(w.examinationList(author).length,1);
 assert.equal(w.monitorExam({id:"demo-invigilator",role:"DEMO_INVIGILATOR"},"demo-exam-001").counts.started,0);
 assert.equal(w.snapshot({...student,studentId:"demo-student-002"}).student.id,"demo-student-002");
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
 assert.throws(()=>w.createQuestion(author,{text:"Which demo structure is tested here?",options:[{key:"A",text:"One"},{key:"A",text:"Duplicate"},{key:"C",text:"Three"},{key:"D",text:"Four"}],answerKey:"A",source:"Synthetic reference"}),{code:"DEMO_QUESTION_INVALID"});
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
 assert.equal(graded[0].score,80);
 assert.equal(graded[0].grade,"B");
 assert.throws(()=>w.results(admin,"demo-exam-001"),{code:"DEMO_RESULTS_NOT_APPROVED"});
 assert.equal(w.approveResults(admin,"demo-exam-001").examId,"demo-exam-001");
 assert.equal(w.results(admin,"demo-exam-001").length,1);
 assert.throws(()=>w.approveResults(admin,"demo-exam-001"),{code:"DEMO_RESULTS_ALREADY_APPROVED"});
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

test("expired attempts are auto-submitted and cannot accept further answers",()=>{
 const w=make();
 const started=w.startAttempt(student,"demo-exam-001");
 tick.value+=121*60*1000;
 const receipt=w.submitAttempt(student,started.id);
 assert.equal(receipt.autoSubmitted,true);
 assert.equal(receipt.status,"SUBMITTED");
 assert.throws(()=>w.saveAnswer(student,started.id,started.questions[0].id,"A"),{code:"DEMO_ATTEMPT_NOT_WRITABLE"});
});
test("result approval is forbidden until every attempt is graded and is a one-time action",()=>{
 const w=make();
 const started=w.startAttempt(student,"demo-exam-001");
 w.submitAttempt(student,started.id);
 w.closeExam(admin,"demo-exam-001");
 assert.throws(()=>w.approveResults(admin,"demo-exam-001"),{code:"DEMO_RESULTS_NOT_READY"});
 assert.throws(()=>w.gradeExam(reviewer,"demo-exam-001"),{code:"DEMO_FORBIDDEN"});
 w.gradeExam(admin,"demo-exam-001");
 assert.equal(w.approveResults(admin,"demo-exam-001").approvedBy,admin.id);
});

test("exam setup accepts only approved unique question IDs and enforces configured attempt limits",()=>{
 const w=make();
 assert.throws(()=>w.createExam(author,{title:"Forbidden exam",questionIds:["demo-question-1"]}),{code:"DEMO_FORBIDDEN"});
 assert.throws(()=>w.createExam(admin,{title:"Invalid question set",questionIds:["not-a-real-question"]}),{code:"DEMO_QUESTION_NOT_FOUND"});
 const created=w.createExam(admin,{title:"Single-attempt demo",questionIds:["demo-question-1"],durationMinutes:60,attemptLimit:1,randomizeQuestions:false,randomizeOptions:false});
 assert.equal(created.status,"DRAFT");
 w.publishExam(admin,created.id);
 const first=w.startAttempt(student,created.id);
 assert.equal(first.questions.length,1);
 w.submitAttempt(student,first.id);
 assert.throws(()=>w.startAttempt(student,created.id),{code:"DEMO_ATTEMPT_LIMIT_REACHED"});
 assert.equal(w.monitorExam({id:"demo-invigilator",role:"DEMO_INVIGILATOR"},created.id).counts.submitted,1);
});

test("scheduled exams enforce opening and closing windows and cap attempt deadlines",()=>{
 const clockState={value:1_800_000_000_000};
 const w=createDemoWorkspace({env,clock:()=>clockState.value});
 const opensAt=new Date(clockState.value+60_000).toISOString();
 const closesAt=new Date(clockState.value+10*60_000).toISOString();
 assert.throws(()=>w.createExam(admin,{title:"Bad window",questionIds:["demo-question-1"],opensAt:closesAt,closesAt:opensAt}),{code:"DEMO_EXAM_SETTINGS_INVALID"});
 const e=w.createExam(admin,{title:"Scheduled demo",questionIds:["demo-question-1"],durationMinutes:120,attemptLimit:1,opensAt,closesAt});
 w.publishExam(admin,e.id);
 assert.throws(()=>w.startAttempt(student,e.id),{code:"DEMO_EXAM_NOT_OPEN"});
 clockState.value+=60_000;
 const started=w.startAttempt(student,e.id);
 assert.equal(Date.parse(started.deadline),Date.parse(closesAt));
 clockState.value=Date.parse(closesAt)+1;
 assert.throws(()=>w.saveAnswer(student,started.id,started.questions[0].id,"A"),{code:"DEMO_ATTEMPT_NOT_WRITABLE"});
 const receipt=w.submitAttempt(student,started.id);
 assert.equal(receipt.autoSubmitted,true);
});
