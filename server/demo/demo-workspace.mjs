import { randomInt, randomUUID } from "node:crypto";

const ROLES = Object.freeze({
  DEMO_ADMIN: new Set(["demo:reset","students:read","students:import","identity:review","questions:read","questions:write","questions:review","exams:read","exams:write","exams:monitor","results:grade","results:approve","results:read","results:export","audit:read"]),
  DEMO_REVIEWER: new Set(["students:read","identity:review","questions:read","questions:review","exams:read","exams:monitor","results:read","audit:read"]),
  DEMO_AUTHOR: new Set(["questions:read","questions:write","exams:read"]),
  DEMO_INVIGILATOR: new Set(["exams:read","exams:monitor"]),
  DEMO_STUDENT: new Set(["student:read","attempt:start","attempt:answer","attempt:submit"])
});
const clone = (value) => structuredClone(value);
const shuffle = (items) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
const nowIso = (clock) => new Date(clock()).toISOString();

function seed() {
  const students = Array.from({length:12},(_,i)=>({
    id:`demo-student-${String(i+1).padStart(3,"0")}`,
    studentNumber:`DEMO-2026-${String(i+1).padStart(3,"0")}`,
    displayName:`Demo Student ${i+1}`, programme:"Human Medicine",
    academicYear:(i%5)+1, semester:(i%2)+1, status:"ACTIVE",
    identityStatus:i<10?"VERIFIED":"PENDING"
  }));
  const questions = Array.from({length:8},(_,i)=>({
    id:`demo-question-${i+1}`,courseId:"demo-course-anatomy",
    text:[ "Which structure carries oxygenated blood from the lungs?","Which bone forms the forehead?","What is the functional unit of the kidney?","Which chamber pumps blood into the aorta?","Where does most nutrient absorption occur?","Which nerve supplies the diaphragm?","What is the normal adult resting heart rhythm called?","Which cells produce antibodies?" ][i],
    options:["A","B","C","D"].map((key,j)=>({key,text:[["Pulmonary vein","Pulmonary artery","Vena cava","Aorta"],["Frontal bone","Parietal bone","Temporal bone","Occipital bone"],["Nephron","Alveolus","Neuron","Lobule"],["Left ventricle","Right ventricle","Left atrium","Right atrium"],["Stomach","Duodenum and jejunum","Colon","Oesophagus"],["Phrenic nerve","Vagus nerve","Radial nerve","Ulnar nerve"],["Sinus rhythm","Atrial flutter","Ventricular fibrillation","Junctional rhythm"],["Plasma cells","Neutrophils","Platelets","Erythrocytes"]][i][j]})),
    answerKey:["A","A","A","A","B","A","A","A"][i],
    explanation:"Demonstration explanation only; verify against the approved course reference.",
    source:"Demo teaching reference — replace with an approved source",
    status:"APPROVED", authorId:"demo-author", reviewerId:"demo-reviewer", version:1
  }));
  return {
    version:1, createdAt:null, students, questions,
    identityCases:[{id:"demo-identity-001",studentId:students[10].id,status:"PENDING",decision:null}],
    exams:[{id:"demo-exam-001",title:"Human Medicine — Practice MCQ",courseId:"demo-course-anatomy",questionIds:questions.slice(0,5).map(q=>q.id),durationMinutes:120,attemptLimit:2,randomizeQuestions:true,randomizeOptions:true,status:"PUBLISHED",opensAt:null,closesAt:null}],
    attempts:[], importBatches:[], audit:[], notifications:[],
    resultApprovals:[]
  };
}

export function createDemoWorkspace({env=process.env,clock=Date.now}={}) {
  if(env.NODE_ENV==="production" || env.ELRAZI_DEMO_MODE!=="true") fail("DEMO_MODE_DISABLED");
  if(env.ELRAZI_DEMO_SEED_CONFIRM!=="CONFIRM_DEMO_ONLY") fail("DEMO_CONFIRMATION_REQUIRED");
  let state=seed();
  const audit=(actor,action,target,details={})=>state.audit.unshift({id:randomUUID(),at:nowIso(clock),actor,action,target,details});
  const authorize=(actor,permission)=>{
    if(!actor || !ROLES[actor.role]?.has(permission)) fail("DEMO_FORBIDDEN");
    return actor;
  };
  const student=(id)=>state.students.find(x=>x.id===id)??fail("DEMO_STUDENT_NOT_FOUND");
  const question=(id)=>state.questions.find(x=>x.id===id)??fail("DEMO_QUESTION_NOT_FOUND");
  const exam=(id)=>state.exams.find(x=>x.id===id)??fail("DEMO_EXAM_NOT_FOUND");
  const attempt=(id)=>state.attempts.find(x=>x.id===id)??fail("DEMO_ATTEMPT_NOT_FOUND");
  const publicQuestion=(q)=>({id:q.id,text:q.text,options:clone(q.options),version:q.version});
  const canReadQuestion = (actor) => authorize(actor,"questions:read");
  return Object.freeze({
    mode:"DEMO_ONLY",
    roles:Object.keys(ROLES),
    snapshot(actor){
      authorize(actor,actor.role==="DEMO_STUDENT"?"student:read":"students:read");
      if(actor.role==="DEMO_STUDENT") {
        const own=student(actor.studentId);
        return {mode:"DEMO_ONLY",student:clone(own),exams:state.exams.filter(e=>e.status==="PUBLISHED").map(e=>({id:e.id,title:e.title,status:e.status})),attempts:clone(state.attempts.filter(a=>a.studentId===own.id).map(({answers,...a})=>({...a,answers:Object.keys(answers).length})))};
      }
      return {mode:"DEMO_ONLY",counts:{students:state.students.length,questions:state.questions.length,exams:state.exams.length,attempts:state.attempts.length,pendingIdentity:state.identityCases.filter(x=>x.status==="PENDING").length},students:clone(state.students),questions:clone(state.questions),exams:clone(state.exams),attempts:clone(state.attempts),audit:clone(state.audit.slice(0,100))};
    },
    questionCatalog(actor){
      canReadQuestion(actor);
      return clone(state.questions.map(({answerKey,explanation,...q})=>q));
    },
    examinationList(actor){
      authorize(actor,"exams:read");
      return clone(state.exams.map(({questionIds,...e})=>({...e,questionCount:questionIds.length})));
    },
    monitorExam(actor,examId){
      authorize(actor,"exams:monitor");const e=exam(examId);
      const attempts=state.attempts.filter(a=>a.examId===examId);
      return {exam:{id:e.id,title:e.title,status:e.status},counts:{started:attempts.length,inProgress:attempts.filter(a=>a.status==="IN_PROGRESS").length,submitted:attempts.filter(a=>["SUBMITTED","GRADED"].includes(a.status)).length,graded:attempts.filter(a=>a.status==="GRADED").length}};
    },
    stageStudentImport(actor,rows){
      authorize(actor,"students:import");
      if(!Array.isArray(rows)||!rows.length||rows.length>5000) fail("DEMO_IMPORT_INVALID");
      const errors=[],seen=new Set(state.students.map(s=>s.studentNumber));
      const normalized=rows.map((r,i)=>{
        const studentNumber=String(r.studentNumber??"").trim();
        const displayName=String(r.displayName??"").trim();
        const year=Number(r.academicYear),semester=Number(r.semester);
        if(!/^DEMO-[A-Z0-9-]{3,40}$/.test(studentNumber)) errors.push({row:i+1,code:"INVALID_DEMO_STUDENT_NUMBER"});
        if(!displayName||displayName.length>120) errors.push({row:i+1,code:"INVALID_DISPLAY_NAME"});
        if(seen.has(studentNumber)) errors.push({row:i+1,code:"DUPLICATE_STUDENT_NUMBER"});
        if(!Number.isInteger(year)||year<1||year>5) errors.push({row:i+1,code:"INVALID_ACADEMIC_YEAR"});
        if(![1,2].includes(semester)) errors.push({row:i+1,code:"INVALID_SEMESTER"});
        seen.add(studentNumber);
        return {studentNumber,displayName,academicYear:year,semester};
      });
      const batch={id:randomUUID(),status:errors.length?"REJECTED":"STAGED",rowCount:rows.length,errors,rows:normalized,createdAt:nowIso(clock)};
      state.importBatches.unshift(batch);audit(actor.id,"STUDENT_IMPORT_STAGED",batch.id,{rows:rows.length,errors:errors.length});
      return clone({...batch,rows:undefined});
    },
    commitStudentImport(actor,batchId){
      authorize(actor,"students:import");
      const b=state.importBatches.find(x=>x.id===batchId)??fail("DEMO_IMPORT_NOT_FOUND");
      if(b.status!=="STAGED") fail("DEMO_IMPORT_NOT_STAGED");
      for(const r of b.rows) state.students.push({id:randomUUID(),...r,programme:"Human Medicine",status:"ACTIVE",identityStatus:"PENDING"});
      b.status="COMMITTED";audit(actor.id,"STUDENT_IMPORT_COMMITTED",b.id,{rows:b.rows.length});
      return {batchId:b.id,status:b.status,imported:b.rows.length};
    },
    decideIdentity(actor,caseId,decision){
      authorize(actor,"identity:review");
      const c=state.identityCases.find(x=>x.id===caseId)??fail("DEMO_IDENTITY_CASE_NOT_FOUND");
      if(c.status!=="PENDING"||!["APPROVE","REJECT"].includes(decision)) fail("DEMO_IDENTITY_DECISION_INVALID");
      c.status=decision==="APPROVE"?"APPROVED":"REJECTED";c.decision={by:actor.id,at:nowIso(clock)};
      student(c.studentId).identityStatus=decision==="APPROVE"?"VERIFIED":"REJECTED";
      audit(actor.id,"IDENTITY_"+decision,c.id);return clone(c);
    },
    createQuestion(actor,input){
      authorize(actor,"questions:write");
      if(!input||typeof input.text!=="string"||input.text.trim().length<10||input.text.trim().length>5000||!Array.isArray(input.options)||![4,5].includes(input.options.length)||!input.options.every(o=>["A","B","C","D","E"].includes(o?.key)&&typeof o.text==="string"&&o.text.trim().length>0&&o.text.trim().length<=500)||new Set(input.options.map(o=>o.key)).size!==input.options.length||!input.options.some(o=>o.key===input.answerKey)||typeof input.source!=="string"||input.source.trim().length<3||input.source.trim().length>500||String(input.explanation??"").length>5000) fail("DEMO_QUESTION_INVALID");
      const q={id:randomUUID(),courseId:input.courseId??"demo-course-anatomy",text:input.text.trim(),options:clone(input.options),answerKey:input.answerKey,explanation:String(input.explanation??""),source:String(input.source),status:"DRAFT",authorId:actor.id,reviewerId:null,version:1};
      state.questions.push(q);audit(actor.id,"QUESTION_CREATED",q.id);return clone(q);
    },
    reviewQuestion(actor,id,decision){
      authorize(actor,"questions:review");
      const q=question(id);
      if(q.status!=="IN_REVIEW"||q.authorId===actor.id||!["APPROVE","REJECT"].includes(decision)) fail("DEMO_QUESTION_REVIEW_INVALID");
      q.status=decision==="APPROVE"?"APPROVED":"DRAFT";q.reviewerId=actor.id;audit(actor.id,"QUESTION_"+decision,q.id);return clone(q);
    },
    submitQuestion(actor,id){
      authorize(actor,"questions:write");const q=question(id);
      if(q.authorId!==actor.id||q.status!=="DRAFT") fail("DEMO_QUESTION_NOT_SUBMITTABLE");
      q.status="IN_REVIEW";audit(actor.id,"QUESTION_SUBMITTED",q.id);return clone(q);
    },
    createExam(actor,input){
      authorize(actor,"exams:write");
      const ids=[...new Set(input?.questionIds??[])];
      if(typeof input?.title!=="string"||!input.title.trim()||input.title.trim().length>160||ids.length<1||ids.length>200||ids.some(id=>question(id).status!=="APPROVED")) fail("DEMO_EXAM_INVALID_QUESTION_SET");
      const duration=Number(input.durationMinutes??120),limit=Number(input.attemptLimit??1);
      const opensAt=input.opensAt==null?null:Date.parse(input.opensAt);
      const closesAt=input.closesAt==null?null:Date.parse(input.closesAt);
      if(!Number.isInteger(duration)||duration<1||duration>300||!Number.isInteger(limit)||limit<1||limit>10||
        (input.opensAt!=null&&!Number.isFinite(opensAt))||(input.closesAt!=null&&!Number.isFinite(closesAt))||
        (opensAt!==null&&closesAt!==null&&opensAt>=closesAt)) fail("DEMO_EXAM_SETTINGS_INVALID");
      const e={id:randomUUID(),title:input.title.trim(),courseId:input.courseId??"demo-course-anatomy",questionIds:ids,durationMinutes:duration,attemptLimit:limit,randomizeQuestions:input.randomizeQuestions!==false,randomizeOptions:input.randomizeOptions!==false,status:"DRAFT",opensAt:opensAt===null?null:new Date(opensAt).toISOString(),closesAt:closesAt===null?null:new Date(closesAt).toISOString()};
      state.exams.push(e);audit(actor.id,"EXAM_CREATED",e.id);return clone(e);
    },
    publishExam(actor,id){
      authorize(actor,"exams:write");const e=exam(id);
      if(e.status!=="DRAFT"||!e.questionIds.length) fail("DEMO_EXAM_NOT_PUBLISHABLE");
      e.status="PUBLISHED";audit(actor.id,"EXAM_PUBLISHED",e.id);return clone(e);
    },
    closeExam(actor,id){
      authorize(actor,"exams:write");const e=exam(id);
      if(e.status!=="PUBLISHED") fail("DEMO_EXAM_NOT_OPEN");
      e.status="CLOSED";e.closesAt=nowIso(clock);
      for(const a of state.attempts.filter(x=>x.examId===id&&x.status==="IN_PROGRESS")){a.status="SUBMITTED";a.submittedAt=e.closesAt;}
      audit(actor.id,"EXAM_CLOSED",e.id);return clone(e);
    },
    startAttempt(actor,examId){
      authorize(actor,"attempt:start");const e=exam(examId),s=student(actor.studentId);
      if(s.identityStatus!=="VERIFIED"||s.status!=="ACTIVE") fail("DEMO_STUDENT_NOT_ELIGIBLE");
      if(e.status!=="PUBLISHED"||(e.opensAt&&clock()<Date.parse(e.opensAt))||(e.closesAt&&clock()>=Date.parse(e.closesAt))) fail("DEMO_EXAM_NOT_OPEN");
      const count=state.attempts.filter(a=>a.examId===examId&&a.studentId===s.id).length;
      if(count>=e.attemptLimit) fail("DEMO_ATTEMPT_LIMIT_REACHED");
      const ids=e.randomizeQuestions?shuffle(e.questionIds):clone(e.questionIds);
      const startedAt=clock();
      const deadlineMs=Math.min(startedAt+e.durationMinutes*60000,e.closesAt?Date.parse(e.closesAt):Number.POSITIVE_INFINITY);
      const a={id:randomUUID(),examId,studentId:s.id,status:"IN_PROGRESS",startedAt:new Date(startedAt).toISOString(),deadline:new Date(deadlineMs).toISOString(),questionIds:ids,answers:{},submittedAt:null,score:null};
      state.attempts.push(a);audit(actor.id,"ATTEMPT_STARTED",a.id);
      return {id:a.id,deadline:a.deadline,questions:ids.map(id=>{const q=question(id),view=publicQuestion(q);if(e.randomizeOptions)view.options=shuffle(view.options);return view;})};
    },
    saveAnswer(actor,attemptId,questionId,optionKey){
      authorize(actor,"attempt:answer");const a=attempt(attemptId);
      const parentExam=exam(a.examId);
      if(a.studentId!==actor.studentId||a.status!=="IN_PROGRESS"||parentExam.status!=="PUBLISHED"||clock()>Date.parse(a.deadline)) fail("DEMO_ATTEMPT_NOT_WRITABLE");
      const q=question(questionId);
      if(!a.questionIds.includes(questionId)||!q.options.some(o=>o.key===optionKey)) fail("DEMO_ANSWER_INVALID");
      a.answers[questionId]=optionKey;a.updatedAt=nowIso(clock);return {saved:true,at:a.updatedAt};
    },
    submitAttempt(actor,id){
      authorize(actor,"attempt:submit");const a=attempt(id);
      if(a.studentId!==actor.studentId||a.status!=="IN_PROGRESS") fail("DEMO_ATTEMPT_NOT_SUBMITTABLE");
      if(clock()>Date.parse(a.deadline)){
        a.status="SUBMITTED";a.submittedAt=a.deadline;a.autoSubmitted=true;
        audit(actor.id,"ATTEMPT_AUTO_SUBMITTED_EXPIRED",a.id);
        return {receiptId:a.id,status:a.status,submittedAt:a.submittedAt,autoSubmitted:true};
      }
      a.status="SUBMITTED";a.submittedAt=nowIso(clock);audit(actor.id,"ATTEMPT_SUBMITTED",a.id);
      return {receiptId:a.id,status:a.status,submittedAt:a.submittedAt};
    },
    gradeExam(actor,examId){
      authorize(actor,"results:grade");const e=exam(examId);
      if(e.status!=="CLOSED") fail("DEMO_RESULTS_NOT_READY");
      const rows=state.attempts.filter(a=>a.examId===examId&&a.status==="SUBMITTED");
      for(const a of rows){
        const correct=a.questionIds.filter(id=>a.answers[id]===question(id).answerKey).length;
        a.score=Number((correct/a.questionIds.length*100).toFixed(2));
        a.grade=a.score>=90?"A":a.score>=80?"B":a.score>=70?"C":a.score>=50?"D":"F";
        a.status="GRADED";
      }
      audit(actor.id,"EXAM_GRADED",examId,{attempts:rows.length});return clone(rows.map(a=>({studentId:a.studentId,attemptId:a.id,score:a.score,grade:a.grade})));
    },
    approveResults(actor,examId){
      authorize(actor,"results:approve");const e=exam(examId);
      if(e.status!=="CLOSED"||state.attempts.some(a=>a.examId===examId&&a.status==="SUBMITTED")||state.attempts.some(a=>a.examId===examId&&a.status!=="GRADED")) fail("DEMO_RESULTS_NOT_READY");
      if(state.resultApprovals.some(x=>x.examId===examId)) fail("DEMO_RESULTS_ALREADY_APPROVED");
      const approval={id:randomUUID(),examId,approvedBy:actor.id,approvedAt:nowIso(clock)};
      state.resultApprovals.push(approval);audit(actor.id,"RESULTS_APPROVED",examId);return clone(approval);
    },
    results(actor,examId){
      authorize(actor,"results:read");const e=exam(examId);if(e.status!=="CLOSED")fail("DEMO_RESULTS_NOT_READY");
      if(!state.resultApprovals.some(x=>x.examId===examId))fail("DEMO_RESULTS_NOT_APPROVED");
      if(state.attempts.some(a=>a.examId===examId&&a.status==="SUBMITTED")) fail("DEMO_RESULTS_NOT_READY");
      return clone(state.attempts.filter(a=>a.examId===examId&&a.status==="GRADED").map(a=>({studentId:a.studentId,studentNumber:student(a.studentId).studentNumber,score:a.score,grade:a.grade})));
    },
    exportResults(actor,examId){
      authorize(actor,"results:export");const rows=this.results(actor,examId);
      const lines=["student_number,score,grade",...rows.map(r=>[r.studentNumber,r.score,r.grade].join(","))];
      audit(actor.id,"RESULTS_EXPORTED",examId,{rows:rows.length});return lines.join("\n");
    },
    auditLog(actor){authorize(actor,"audit:read");return clone(state.audit);},
    reset(actor){
      authorize(actor,"demo:reset");state=seed();audit(actor.id,"DEMO_RESET","workspace");return {reset:true,mode:"DEMO_ONLY",students:state.students.length,questions:state.questions.length};
    }
  });
}
