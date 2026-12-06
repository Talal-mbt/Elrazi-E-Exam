import { useEffect, useMemo, useState } from "react";
import StudentPortalPreview from "./preview/StudentPortalPreview";
import ExamPreview from "./preview/ExamPreview";
import { Logo, PreviewNotice, Status } from "./preview/PreviewPrimitives";
import AdminOperationsPanel from "./components/AdminOperationsPanel";
import AdminIdentityReviewPanel from "./components/AdminIdentityReviewPanel";
import AdminStudentDirectoryPanel from "./components/AdminStudentDirectoryPanel";
import AdminAcademicStructurePanel from "./components/AdminAcademicStructurePanel";
import StudentOperationsPortal from "./components/StudentOperationsPortal";
import { authApi, clearApiAccessToken, getApiSession, hasApiAccessToken, type AuthSession } from "./lib/api";
import SignInPage from "./components/SignInPage";
import PasswordChangePage from "./components/PasswordChangePage";
import StaffMfaEnrollmentPage from "./components/StaffMfaEnrollmentPage";
import StaffDirectoryPanel from "./components/StaffDirectoryPanel";
import AuditLogPanel from "./components/AuditLogPanel";
import { appRouteHash, resolveAppRoute } from "./lib/route-map";

type Section = "Overview" | "Students" | "Academic Structure" | "Identity Review" | "Question Bank" | "Examinations" | "Results Review" | "Staff & Roles" | "Audit Log" | "Settings";
type Student = { id: string; name: string; number: string; college: string; year: string; status: "Active" | "Pending" | "Suspended"; batch: string };
type Question = { id: string; subject: string; topic: string; stem: string; status: "Draft" | "In review" | "Approved"; source: string; options?: string[]; correctOption?: string; explanation?: string };
type Exam = { id: string; title: string; subject: string; date: string; duration: string; status: "Draft" | "Scheduled" | "Open" | "Closed"; selectionMode?: "Fixed" | "Random"; maxAttempts?: number; randomizeQuestions?: boolean; randomizeOptions?: boolean };
const demoProgrammes = [
  { code: "MED", college: "Medicine", duration: 5, intakeStart: 2022, perIntake: 300 },
  { code: "DEN", college: "Dentistry", duration: 5, intakeStart: 2022, perIntake: 300 },
  { code: "PHA", college: "Pharmacy", duration: 5, intakeStart: 2022, perIntake: 300 },
  { code: "LAB", college: "Medical Laboratory Sciences", duration: 4, intakeStart: 2023, perIntake: 375 },
  { code: "IT", college: "Information Technology", duration: 4, intakeStart: 2023, perIntake: 375 },
  { code: "BUS", college: "Business Administration", duration: 4, intakeStart: 2023, perIntake: 375 },
  { code: "RAD", college: "Medical Radiologic Sciences", duration: 4, intakeStart: 2023, perIntake: 375 },
  { code: "DT", college: "Dental Technology", duration: 4, intakeStart: 2023, perIntake: 375 }
];
const yearLabels = ["First", "Second", "Third", "Fourth", "Fifth"];
function buildDemoStudents(): Student[] {
  return demoProgrammes.flatMap(programme =>
    Array.from({ length: 2026 - programme.intakeStart + 1 }, (_, intakeIndex) => {
      const batch = programme.intakeStart + intakeIndex;
      return Array.from({ length: programme.perIntake }, (_, index) => {
        const sequence = String(index + 1).padStart(4, "0");
        const number = `DEMO-${programme.code}-${batch}-${sequence}`;
        const level = 2026 - batch + 1;
        return {
          id: number,
          name: `Demo Student ${programme.code} ${batch} ${sequence}`,
          number,
          college: programme.college,
          year: yearLabels[level - 1] ?? `Year ${level}`,
          status: (index + 1) % 101 === 0 ? "Suspended" as const : "Active" as const,
          batch: String(batch)
        };
      });
    }).flat()
  );
}
const initialStudents: Student[] = buildDemoStudents();
const initialQuestions: Question[] = [
  { id: "Q-001", subject: "Obs and Gyne", topic: "Obstetrics", stem: "A pregnant patient at 32 weeks presents with painless vaginal bleeding...", status: "Approved", source: "University-approved reference" },
  { id: "Q-002", subject: "Internal Medicine", topic: "Cardiology", stem: "Which finding is most consistent with left ventricular failure?", status: "In review", source: "Harrison's Principles of Internal Medicine" },
  { id: "Q-003", subject: "Surgery", topic: "Trauma", stem: "A patient presents after blunt abdominal trauma...", status: "Draft", source: "Bailey & Love" }
];
const initialExams: Exam[] = [
  { id: "EX-101", title: "Final Examination", subject: "Obs and Gyne", date: "2026-12-12 · 09:00", duration: "2 hours", status: "Scheduled" },
  { id: "EX-102", title: "Midterm Assessment", subject: "Internal Medicine", date: "2026-12-15 · 11:00", duration: "90 minutes", status: "Draft" },
  { id: "EX-103", title: "Surgery Mock Exam", subject: "Surgery", date: "2026-11-28 · 09:00", duration: "2 hours", status: "Closed" }
];
const menu: { section: Section; icon: string }[] = [
  { section: "Overview", icon: "⌂" }, { section: "Students", icon: "♙" }, { section: "Academic Structure", icon: "▦" },
  { section: "Identity Review", icon: "▣" }, { section: "Question Bank", icon: "☷" }, { section: "Examinations", icon: "▤" },
  { section: "Results Review", icon: "✓" }, { section: "Staff & Roles", icon: "♧" }, { section: "Audit Log", icon: "≡" }, { section: "Settings", icon: "⚙" }
];

function getInitialView(): "student" | "admin" | "exam" {
  return resolveAppRoute(window.location.hash, window.location.search).surface;
}
function updatePreviewView(view: "student" | "admin" | "exam", section?: Section) {
  window.location.hash = appRouteHash(view, section);
}
function getInitialAdminSection(): Section {
  return resolveAppRoute(window.location.hash, window.location.search).adminSection;
}

export default function App() {
  const [surface, setSurface] = useState<"student" | "admin">(() => getInitialView() === "admin" ? "admin" : "student");
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => getApiSession());
  const [authChecked, setAuthChecked] = useState(false);
  const [adminSection, setAdminSection] = useState<Section>(() => getInitialAdminSection());
  function navigateAdminSection(section: Section) {
    setAdminSection(section);
    updatePreviewView("admin", section);
  }
  const [students, setStudents] = useState(initialStudents);
  const [questions, setQuestions] = useState(initialQuestions);
  const [exams, setExams] = useState(initialExams);
  const [search, setSearch] = useState("");
  const [studentPage, setStudentPage] = useState(1);
  const [studentPageSize, setStudentPageSize] = useState(25);
  const [studentCollegeFilter, setStudentCollegeFilter] = useState("All faculties");
  const [studentYearFilter, setStudentYearFilter] = useState("All years");
  const [studentStatusFilter, setStudentStatusFilter] = useState("All statuses");
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [showQuestionForm, setShowQuestionForm] = useState(false);
  const [showExamForm, setShowExamForm] = useState(false);
  const [notice, setNotice] = useState("");
  const [identityStatus, setIdentityStatus] = useState(["Pending review", "Pending review"]);
  const [published, setPublished] = useState(false);
  const [examMode, setExamMode] = useState(() => getInitialView() === "exam");
  useEffect(() => {
    let active = true;
    authApi.session().then((session) => {
      if (!active) return;
      setAuthSession(session);
      const target = session.principal.type === "STAFF" ? "admin" : "student";
      setSurface(target);
      if (window.location.hash === "#/login" || !window.location.hash) updatePreviewView(target, target === "admin" ? "Overview" : undefined);
    }).catch(() => {
      if (active) { clearApiAccessToken(); setAuthSession(null); }
    }).finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const syncRoute = () => {
      if (window.location.hash === "#/login") { setSurface("student"); setExamMode(false); return; }
      const route = resolveAppRoute(window.location.hash, window.location.search);
      let nextSurface: "student" | "admin" = route.surface === "admin" ? "admin" : "student";
      if (authSession?.principal.type === "STUDENT" && nextSurface === "admin") nextSurface = "student";
      if (authSession?.principal.type === "STAFF" && nextSurface === "student") nextSurface = "admin";
      setSurface(nextSurface);
      setAdminSection(route.adminSection);
      if (authSession && nextSurface !== route.surface) updatePreviewView(nextSurface, nextSurface === "admin" ? "Overview" : undefined);
      setExamMode(route.surface === "exam");
    };
    window.addEventListener("hashchange", syncRoute);
    window.addEventListener("popstate", syncRoute);
    return () => {
      window.removeEventListener("hashchange", syncRoute);
      window.removeEventListener("popstate", syncRoute);
    };
  }, [authSession]);
  const filteredStudents = useMemo(() => students.filter(s => [s.name, s.number, s.college, s.batch].join(" ").toLowerCase().includes(search.toLowerCase()) && (studentCollegeFilter === "All faculties" || s.college === studentCollegeFilter) && (studentYearFilter === "All years" || s.year === studentYearFilter) && (studentStatusFilter === "All statuses" || s.status === studentStatusFilter)), [students, search, studentCollegeFilter, studentYearFilter, studentStatusFilter]);
  const studentPageCount = Math.max(1, Math.ceil(filteredStudents.length / studentPageSize));
  const visibleStudents = useMemo(() => filteredStudents.slice((studentPage - 1) * studentPageSize, studentPage * studentPageSize), [filteredStudents, studentPage, studentPageSize]);
  const filteredQuestions = useMemo(() => questions.filter(q => [q.stem, q.subject, q.topic, q.id].join(" ").toLowerCase().includes(search.toLowerCase())), [questions, search]);
  const filteredExams = useMemo(() => exams.filter(e => [e.title, e.subject, e.id].join(" ").toLowerCase().includes(search.toLowerCase())), [exams, search]);
  function flash(message: string) { setNotice(message); window.setTimeout(() => setNotice(""), 2800); }

  const handleAuthenticated = (session: AuthSession) => {
    setAuthSession(session);
    const target = session.principal.type === "STAFF" ? "admin" : "student";
    setSurface(target);
    setExamMode(false);
    updatePreviewView(target, target === "admin" ? "Overview" : undefined);
  };
  const handleSignOut = async () => {
    try {
      await authApi.logout();
      setAuthSession(null);
      setSurface("student");
      window.location.hash = "#/login";
    } catch {
      setNotice("Sign out could not be completed. Please retry.");
    }
  };
  if (window.location.hash === "#/login" && !hasApiAccessToken()) return authChecked
    ? <SignInPage onAuthenticated={handleAuthenticated} />
    : <main className="auth-site"><section className="auth-form-panel"><div className="auth-card">Checking your existing university session…</div></section></main>;
  if (authSession?.mustChangePassword) return <PasswordChangePage onComplete={() => {
    const updated = getApiSession();
    if (updated) setAuthSession(updated);
    updatePreviewView(authSession.principal.type === "STAFF" ? "admin" : "student", authSession.principal.type === "STAFF" ? "Overview" : undefined);
  }} />;
  if (authSession?.authLevel === "ENROLLMENT" && !authSession.mustChangePassword) {
    return <StaffMfaEnrollmentPage
      onSignOut={handleSignOut}
      onComplete={async () => {
        const refreshed = await authApi.session();
        setAuthSession(refreshed);
        setSurface("admin");
        updatePreviewView("admin", "Overview");
      }}
    />;
  }
  if (examMode && !authSession) return <ExamPreview onExit={() => { setExamMode(false); setSurface("student"); updatePreviewView("student"); }} />;
  if (surface === "student") return hasApiAccessToken()
    ? <StudentOperationsPortal onSignOut={handleSignOut} />
    : <StudentPortalPreview onAdmin={() => { setSurface("admin"); updatePreviewView("admin"); }} onStartExam={() => { setExamMode(true); updatePreviewView("exam"); }} onSignIn={() => { window.location.hash = "#/login"; }} />;

  // Authenticated sessions must never fall through to the local mock-data workspace.
  // Only modules backed by the authorized server API are exposed in this surface.
  if (hasApiAccessToken()) return <main className="workspace">
    <header className="workspace-top"><Logo /><div className="workspace-search"><span>⌕</span><input aria-label="Search workspace" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search students, exams, questions..." /></div><div className="top-actions"><span className="secure-label">◈ Secure university workspace</span><button className="outline-btn" onClick={handleSignOut}>Sign out</button><div className="user-chip"><span>SA</span><div><b>System Administrator</b><small>Authenticated session</small></div></div></div></header>
    <div className="workspace-layout">
      <aside className="side-nav"><div className="side-brand"><Logo compact/><span>EXAMINATION OPERATIONS</span></div><div className="nav-caption">CONTROL CENTER</div>{menu.map(item => <button key={item.section} className={adminSection === item.section ? "selected" : ""} onClick={() => navigateAdminSection(item.section)}><span>{item.icon}</span>{item.section}</button>)}<div className="side-foot">ELRAZI E-EXAM PLATFORM<br/>Authenticated workspace</div></aside>
      <section className="workspace-content">
        <div className="page-heading"><div><div className="eyebrow">ELRAZI CONTROL CENTER / {adminSection.toUpperCase()}</div><h1>{adminSection}</h1><p>{sectionDescription(adminSection)}</p></div></div>
        {adminSection === "Academic Structure" && <AdminAcademicStructurePanel />}
        {adminSection === "Students" && <AdminStudentDirectoryPanel />}
        {adminSection === "Identity Review" && <AdminIdentityReviewPanel />}
        {adminSection === "Staff & Roles" && <StaffDirectoryPanel />}
        {adminSection === "Audit Log" && <AuditLogPanel />}
        {adminSection === "Question Bank" && <AdminOperationsPanel mode="questions" />}
        {adminSection === "Examinations" && <AdminOperationsPanel mode="exams" />}
        {adminSection === "Results Review" && <AdminOperationsPanel mode="results" />}
        {!["Academic Structure", "Students", "Identity Review", "Question Bank", "Examinations", "Results Review", "Staff & Roles", "Audit Log"].includes(adminSection) && <section className="panel"><div className="panel-toolbar"><div><h2>{adminSection}</h2><p>This module is not connected to the production API yet. Demo records are intentionally hidden in authenticated sessions.</p></div></div><div className="identity-warning">No mock data is shown here. This section will become available after its server-side services, scoped permissions and audit events are implemented and tested.</div></section>}
      </section>
    </div>
  </main>;

  return <main className="workspace"><PreviewNotice />
    <header className="workspace-top"><Logo /><div className="workspace-search"><span>⌕</span><input aria-label="Search demonstration workspace" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search students, examinations, questions..." /></div><div className="top-actions"><span className="secure-label">◈ Examination operations</span><button className="outline-btn" onClick={() => { window.location.hash = "#/login"; }}>University sign in</button><button className="outline-btn" onClick={() => { setSurface("student"); updatePreviewView("student"); }}>Student Portal ↗</button><div className="user-chip"><span>SA</span><div><b>System Administrator</b><small>Preview workspace</small></div></div></div></header>
    <div className="workspace-layout">
      <aside className="side-nav"><div className="side-brand"><Logo compact/><span>EXAMINATION OPERATIONS</span></div><div className="nav-caption">UNIVERSITY WORKSPACE</div>{menu.map(item => <button key={item.section} className={adminSection === item.section ? "selected" : ""} onClick={() => { navigateAdminSection(item.section); setSearch(""); }}><span>{item.icon}</span>{item.section}</button>)}<div className="side-foot">ELRAZI E-EXAM PLATFORM<br/>Version 0.2 · Preview</div></aside>
      <section className="workspace-content">
        <div className="page-heading"><div><div className="eyebrow">ELRAZI CONTROL CENTER / {adminSection.toUpperCase()}</div><h1>{adminSection}</h1><p>{sectionDescription(adminSection)}</p></div><div className="heading-date">SATURDAY · 05 DECEMBER 2026</div></div>
        {notice && <div className="toast">{notice}</div>}
        {adminSection === "Overview" && <Overview students={students} questions={questions} exams={exams} identityStatus={identityStatus} onNavigate={navigateAdminSection} />}
        {adminSection === "Students" && <section className="panel"><div className="panel-toolbar"><div><h2>Student directory</h2><p>Search and inspect registered student records.</p></div><div className="toolbar-actions"><button className="outline-btn" onClick={() => setShowBulkImport(true)}>⇧ Bulk CSV import</button><button className="primary-btn" onClick={() => {setEditingStudent(null);setShowStudentForm(true);}}>＋ Add student</button></div></div><SearchBox value={search} onChange={value=>{setSearch(value);setStudentPage(1);}} placeholder="Search by name, university number, college or batch..." /><div className="student-filter-row"><label>Faculty<select value={studentCollegeFilter} onChange={e=>{setStudentCollegeFilter(e.target.value);setStudentPage(1);}}><option>All faculties</option>{demoProgrammes.map(p=><option key={p.code}>{p.college}</option>)}</select></label><label>Academic year<select value={studentYearFilter} onChange={e=>{setStudentYearFilter(e.target.value);setStudentPage(1);}}><option>All years</option>{yearLabels.map(y=><option key={y}>{y}</option>)}</select></label><label>Status<select value={studentStatusFilter} onChange={e=>{setStudentStatusFilter(e.target.value);setStudentPage(1);}}><option>All statuses</option><option>Active</option><option>Suspended</option><option>Pending</option></select></label><button className="soft-btn" onClick={()=>{setSearch("");setStudentCollegeFilter("All faculties");setStudentYearFilter("All years");setStudentStatusFilter("All statuses");setStudentPage(1);}}>Clear filters</button></div><DataTable headers={["Student", "University number", "College", "Academic year", "Batch", "Status", "Action"]}>{visibleStudents.map(s => <tr key={s.id}><td><b>{s.name}</b><small>{s.id}</small></td><td>{s.number}</td><td>{s.college}</td><td>{s.year}</td><td>{s.batch}</td><td><Status>{s.status}</Status></td><td><button className="table-action" onClick={()=>{setEditingStudent(s);setShowStudentForm(true);}}>Edit</button></td></tr>)}</DataTable><div className="pagination-bar"><span>Showing {filteredStudents.length===0?0:(studentPage-1)*studentPageSize+1}–{Math.min(studentPage*studentPageSize,filteredStudents.length)} of {filteredStudents.length.toLocaleString()} matching records · {students.length.toLocaleString()} total demo students</span><div><label>Rows <select value={studentPageSize} onChange={e=>{setStudentPageSize(Number(e.target.value));setStudentPage(1);}}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><button disabled={studentPage<=1} onClick={()=>setStudentPage(v=>Math.max(1,v-1))}>Previous</button><b>Page {studentPage} / {studentPageCount}</b><button disabled={studentPage>=studentPageCount} onClick={()=>setStudentPage(v=>Math.min(studentPageCount,v+1))}>Next</button></div></div></section>}
        {adminSection === "Academic Structure" && <AcademicStructure onNotice={flash} />}
        {adminSection === "Identity Review" && <section className="panel"><div className="panel-toolbar"><div><h2>Identity verification queue</h2><p>Only authorized reviewers should access submitted identity evidence.</p></div><Status>2 pending</Status></div><div className="identity-warning">Privacy boundary: this preview contains no identity documents, photographs or biometric data. Production review requires private encrypted storage and audited access.</div>{["ST-0003 · Demo Student Three","ST-0005 · Demo Student Five"].map((name,i)=><div className="review-card" key={name}><div className="review-avatar">ID</div><div className="review-main"><b>{name}</b><small>Document submitted · {i===0?"National identity card":"Passport"} · Received {i===0?"Today":"Yesterday"}</small><Status>{identityStatus[i]}</Status></div><div className="review-actions"><button className="outline-btn" onClick={()=>flash("No real document is attached in demo mode.")}>View evidence</button><button className="primary-btn" onClick={()=>setIdentityStatus(v=>v.map((x,j)=>j===i?"Approved in demo":x))}>Approve demo</button><button className="soft-btn" onClick={()=>setIdentityStatus(v=>v.map((x,j)=>j===i?"Resubmission requested":x))}>Request resubmission</button></div></div>)}</section>}
        {adminSection === "Question Bank" && (hasApiAccessToken() ? <AdminOperationsPanel mode="questions" /> : <section className="panel"><div className="panel-toolbar"><div><h2>Question repository</h2><p>Drafting, independent review and approval workflow.</p></div><button className="primary-btn" onClick={()=>setShowQuestionForm(true)}>＋ Create question</button></div><SearchBox value={search} onChange={setSearch} placeholder="Search question text, subject or topic..." /><DataTable headers={["Question ID","Question preview","Subject / topic","Source","Workflow"]}>{filteredQuestions.map(q=><tr key={q.id}><td><b>{q.id}</b></td><td className="question-preview">{q.stem}</td><td>{q.subject}<small>{q.topic}</small></td><td>{q.source}</td><td><Status>{q.status}</Status></td></tr>)}</DataTable><div className="panel-note">Approval is a separate permission from authoring. An author cannot approve their own question. Bulk Excel/PDF import will be added in the next build increment.</div></section>)}
        {adminSection === "Examinations" && (hasApiAccessToken() ? <AdminOperationsPanel mode="exams" /> : <section className="panel"><div className="panel-toolbar"><div><h2>Examination schedule</h2><p>Configure question count, duration, assignment and availability.</p></div><button className="primary-btn" onClick={()=>setShowExamForm(true)}>＋ Create examination</button></div><SearchBox value={search} onChange={setSearch} placeholder="Search by examination, course or ID..." /><DataTable headers={["Exam ID","Examination","Course","Date & time","Duration","Status","Action"]}>{filteredExams.map(e=><tr key={e.id}><td><b>{e.id}</b></td><td>{e.title}</td><td>{e.subject}</td><td>{e.date}</td><td>{e.duration}</td><td><Status>{e.status}</Status></td><td><button className="table-action" onClick={()=>flash(e.status==="Draft"?"Draft opened in preview.":"Exam details are preview-only.")}>Manage</button></td></tr>)}</DataTable><div className="panel-note">Default configuration: 200 MCQs · 2 hours · 0.5 mark per correct answer · no negative marking.</div></section>)}
        {adminSection === "Results Review" && (hasApiAccessToken() ? <AdminOperationsPanel mode="results" /> : <section className="panel"><div className="panel-toolbar"><div><h2>Administrative results review</h2><p>Results are private to authorized administrators after exam closure and grading completion.</p></div><Status>{published?"Viewed in demo":"Awaiting exam completion"}</Status></div><div className="result-summary"><div><small>Examination</small><b>EX-101 · Final Examination</b></div><div><small>Submitted attempts</small><b>184 / 184</b></div><div><small>Grading state</small><b>Complete (sample)</b></div></div><div className="identity-warning">Illustrative sample only. Production results remain visible only to authorized administrators after exam closure and complete grading.</div><button className="primary-btn" disabled={published} onClick={()=>{setPublished(true);flash("Private admin result view opened in this local preview only.");}}>Open private results (demo)</button><h3 className="subheading">Grade distribution · sample</h3><div className="grade-bars">{[["A",22],["B",31],["C",48],["D",55],["F",28]].map(([g,n])=><div key={g}><span>{g}</span><i><b style={{width:(Number(n)/55*100)+"%"}} /></i><small>{n}</small></div>)}</div></section>)}
        {adminSection === "Staff & Roles" && <StaffRoles onNotice={flash} />}
        {adminSection === "Audit Log" && <section className="panel"><div className="panel-toolbar"><div><h2>Administrative activity</h2><p>Append-only audit history for sensitive operations.</p></div><Status>Read-only</Status></div><DataTable headers={["Time","Actor","Action","Target","Result"]}>{[["09:42","Demo Administrator","QUESTION_APPROVED","Q-001","Success"],["09:15","Demo Registrar","STUDENT_RECORD_VIEWED","ST-0002","Success"],["Yesterday","Demo Exam Manager","EXAM_CREATED","EX-101","Success"],["Yesterday","Demo Reviewer","IDENTITY_CASE_OPENED","CASE-008","Success"]].map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</DataTable><div className="panel-note">Audit entries in this screen are illustrative. Production logs must be server-generated and protected against alteration.</div></section>}
        {adminSection === "Settings" && <Settings onNotice={flash} />}
      </section>
    </div>
    {showStudentForm && <StudentForm initialStudent={editingStudent ?? undefined} onClose={()=>{setShowStudentForm(false);setEditingStudent(null);}} onSave={s=>{const duplicate=students.some(x=>x.number===s.number && x.id!==s.id);if(duplicate){flash("This university number already exists. No record was changed.");return;}setStudents(v=>editingStudent?v.map(x=>x.id===editingStudent.id?s:x):[s,...v]);setShowStudentForm(false);setEditingStudent(null);flash(editingStudent?"Student record updated in local preview only.":"Student record added to local preview only.");}} />}
    {showBulkImport && <BulkStudentImport existingNumbers={new Set(students.map(s=>s.number))} onClose={()=>setShowBulkImport(false)} onImport={rows=>{setStudents(v=>[...rows,...v]);setShowBulkImport(false);flash(rows.length+" student records added to local preview only.");}} />}
    {showQuestionForm && <QuestionForm onClose={()=>setShowQuestionForm(false)} onSave={q=>{setQuestions(v=>[q,...v]);setShowQuestionForm(false);flash("Draft question added to the local preview.");}} />}
    {showExamForm && <ExamForm onClose={()=>setShowExamForm(false)} onSave={e=>{setExams(v=>[e,...v]);setShowExamForm(false);flash("Examination draft created in local preview.");}} />}
  </main>;
}

function sectionDescription(s: Section) {
  const d: Record<Section,string> = {Overview:"University-wide examination operations at a glance.",Students:"Student identities, enrollment status and academic records.", "Academic Structure":"Maintain the university's colleges, departments, programmes and academic periods.", "Identity Review":"Review student identity verification requests.", "Question Bank":"Create, review and maintain the university MCQ repository.", Examinations:"Create examinations, configure attempts and assign eligible students.", "Results Review":"Review results privately after exam closure and completed grading.", "Staff & Roles":"Manage staff accounts and scoped permissions.", "Audit Log":"Trace sensitive administrative actions.", Settings:"Platform configuration and operational safeguards."};
  return d[s];
}
function SearchBox({value,onChange,placeholder}:{value:string;onChange:(v:string)=>void;placeholder:string}) { return <div className="search-box"><span>⌕</span><input value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></div>; }
function DataTable({headers,children}:{headers:string[];children:React.ReactNode}) { return <div className="table-scroll"><table className="data-table"><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>; }
function Overview({students,questions,exams,identityStatus,onNavigate}:{students:Student[];questions:Question[];exams:Exam[];identityStatus:string[];onNavigate:(s:Section)=>void}) {
  const metrics=[["Registered students",students.length.toLocaleString(),"Sample records","♙","blue"],["Question bank",questions.length.toLocaleString(),"Across demo subjects","▤","gold"],["Scheduled exams",exams.filter(e=>e.status==="Scheduled").length.toString(),"Upcoming assessments","◷","teal"],["Identity reviews",identityStatus.filter(s=>s==="Pending review").length.toString(),"Require authorized review","◇","rose"]];
  return <><div className="metric-grid">{metrics.map(([a,b,c,icon,tone])=><div className={"metric-card metric-"+tone} key={a}><span className="metric-icon">{icon}</span><div className="metric-copy"><span>{a}</span><b>{b}</b><small>{c}</small></div><i className="metric-spark" aria-hidden="true"/></div>)}</div><div className="dashboard-grid"><section className="panel"><div className="panel-toolbar"><div><h2>Upcoming examinations</h2><p>Next scheduled university assessments.</p></div><button className="text-link" onClick={()=>onNavigate("Examinations")}>View all →</button></div>{exams.filter(e=>e.status==="Scheduled"||e.status==="Draft").map(e=><div className="list-row" key={e.id}><div className="list-icon">▤</div><div className="list-grow"><b>{e.title}</b><small>{e.subject} · {e.date}</small></div><Status>{e.status}</Status></div>)}</section><section className="panel"><div className="panel-toolbar"><div><h2>Tasks requiring attention</h2><p>Operational review queue.</p></div></div><button className="task-row" onClick={()=>onNavigate("Identity Review")}><span className="task-dot amber"/>Identity verification requests<small>{identityStatus.filter(s=>s==="Pending review").length} pending →</small></button><button className="task-row" onClick={()=>onNavigate("Question Bank")}><span className="task-dot blue"/>Questions awaiting review<small>{questions.filter(q=>q.status==="In review").length} pending →</small></button><button className="task-row" onClick={()=>onNavigate("Results Review")}><span className="task-dot green"/>Private result review queue<small>Open queue →</small></button></section></div><section className="panel quick-panel"><h2>Quick access</h2><div className="quick-grid">{(["Students","Question Bank","Examinations","Staff & Roles"] as Section[]).map((s,i)=><button key={s} onClick={()=>onNavigate(s)}><span>{["♙","☷","▤","♧"][i]}</span><b>{s}</b><small>Open module →</small></button>)}</div></section></>;
}
function AcademicStructure({onNotice}:{onNotice:(s:string)=>void}) {
  const catalogue=[
    ["Medicine","5 years","Published historical duration"],
    ["Dentistry","5 years","Published historical duration"],
    ["Pharmacy","5 years","Published historical duration"],
    ["Medical Laboratory Sciences","4 years","Published historical duration"],
    ["Information Technology","4 years","Published historical duration"],
    ["Business Administration","4 years","Confirm current plan"],
    ["Medical Radiologic Sciences","4 years","Provisional demo assumption"],
    ["Dental Technology","4 years","Provisional demo assumption"]
  ];
  const groups=[["Colleges / faculties","9 demo colleges (8 undergraduate + Graduate Studies)"],["Departments","9 generic demo departments"],["Programmes","8 demo programme models"],["Intake cohorts","35 cohorts · 2022–2026"],["Academic years","2022/23 through 2026/27"],["Semesters","2 semesters per academic year"],["Courses","140 demo courses · 4 per programme year"]];
  return <section className="panel"><div className="panel-toolbar"><div><h2>Academic configuration</h2><p>Editable reference catalogue for the isolated 12,000-student demo.</p></div><button className="primary-btn" onClick={()=>onNotice("The catalogue is a demo baseline. Official registrar values will replace it during controlled setup.")}>＋ Add record</button></div><div className="structure-grid">{groups.map(([a,b])=><article key={a}><span>▦</span><div><b>{a}</b><small>{b}</small></div><button onClick={()=>onNotice(a+" configuration opened in demo preview.")}>Configure →</button></article>)}</div><h3 className="subheading">Demo programme catalogue</h3><div className="table-scroll"><table className="data-table"><thead><tr><th>Faculty / programme</th><th>Duration</th><th>Duration source / status</th></tr></thead><tbody>{catalogue.map(([name,duration,source])=><tr key={name}><td><b>{name}</b></td><td>{duration}</td><td>{source}</td></tr>)}</tbody></table></div><div className="panel-note">Durations shown as provisional are demo assumptions only. Nursing, Optometry and Physiotherapy appear in an older admission guide but are not seeded until the registrar confirms whether they remain active and provides the approved structure.</div></section>;
}
function StaffRoles({onNotice}:{onNotice:(s:string)=>void}) {
  const roles=[["Super Administrator","Full university-wide authority"],["Examination Manager","Create and manage examinations"],["Question Editor","Create and edit draft questions"],["Question Reviewer","Independent question approval"],["Results Officer","Review and publish approved results"],["College Registrar","Manage records within assigned college"],["Invigilator","Monitor assigned examination sessions"]];
  return <section className="panel"><div className="panel-toolbar"><div><h2>Staff accounts and access roles</h2><p>Role-based access with least-privilege and academic scope.</p></div><button className="primary-btn" onClick={()=>onNotice("Staff invitation requires the production identity provider.")}>＋ Invite staff</button></div><div className="role-grid">{roles.map(([a,b])=><article key={a}><div className="role-icon">♙</div><div><b>{a}</b><small>{b}</small></div><button onClick={()=>onNotice("Role permissions are configured by the authorized super administrator.")}>Permissions →</button></article>)}</div><div className="identity-warning">No shared default passwords. Production staff access must use verified accounts, MFA and audited role assignments.</div></section>;
}
function Settings({onNotice}:{onNotice:(s:string)=>void}) {
  return <section className="panel"><h2>Platform settings</h2><p className="muted">University-wide configuration preview.</p><div className="settings-list">{[["Default question count","200 questions"],["Default examination duration","120 minutes"],["Correct answer mark","0.5"],["Negative marking","Disabled"],["Result visibility","Admin-only after exam closure and grading"],["Question order","Configurable per examination"],["Option order","Configurable per examination"],["Student identity","Approval required"],["Audit trail","Enabled by design"]].map(([a,b])=><div key={a}><span>{a}</span><b>{b}</b></div>)}</div><button className="outline-btn" onClick={()=>onNotice("Settings are read-only in the demo build.")}>Save configuration</button></section>;
}
function StudentForm({onClose,onSave,initialStudent}:{onClose:()=>void;onSave:(s:Student)=>void;initialStudent?:Student}) {
  const [name,setName]=useState(initialStudent?.name ?? "");
  const [number,setNumber]=useState(initialStudent?.number ?? "");
  const [college,setCollege]=useState(initialStudent?.college ?? "Medicine");
  const [year,setYear]=useState(initialStudent?.year ?? "First");
  const [batch,setBatch]=useState(initialStudent?.batch ?? "2026");
  const [status,setStatus]=useState<Student["status"]>(initialStudent?.status ?? "Pending");
  return <div className="modal-backdrop"><form className="modal-card" onSubmit={e=>{e.preventDefault();onSave({id:initialStudent?.id ?? "ST-"+Date.now().toString().slice(-5),name,number,college,year,batch,status});}}>
    <div className="modal-heading"><div><span className="eyebrow">STUDENT RECORD</span><h2>{initialStudent?"Edit student preview record":"Add student preview record"}</h2></div><button type="button" className="close-btn" onClick={onClose}>×</button></div>
    <label>Student full name<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Full name as registered"/></label>
    <label>University number<input required value={number} onChange={e=>setNumber(e.target.value)} placeholder="Keep leading zeros, e.g. 002145"/></label>
    <div className="form-grid"><label>College<select value={college} onChange={e=>setCollege(e.target.value)}><option>Medicine</option><option>Dentistry</option><option>Pharmacy</option><option>Medical Laboratory Sciences</option><option>Information Technology</option><option>Business Administration</option><option>Medical Radiologic Sciences</option><option>Dental Technology</option></select></label><label>Academic year<select value={year} onChange={e=>setYear(e.target.value)}>{["First","Second","Third","Fourth","Fifth"].map(y=><option key={y}>{y}</option>)}</select></label></div>
    <label>Admission batch<input required value={batch} onChange={e=>setBatch(e.target.value)} placeholder="e.g. 2026"/></label>
    <label>Academic status<select value={status} onChange={e=>setStatus(e.target.value as Student["status"])}><option>Pending</option><option>Active</option><option>Suspended</option></select></label>
    <div className="identity-warning">Preview only. Production provisioning must link the verified identity to the official registrar record before enabling exam eligibility.</div>
    <div className="modal-actions"><button type="button" className="outline-btn" onClick={onClose}>Cancel</button><button type="submit" className="primary-btn">{initialStudent?"Save changes":"Save preview record"}</button></div>
  </form></div>;
}
function parseCsvRows(source:string):string[][] {
  const rows:string[][]=[]; let row:string[]=[]; let cell=""; let quoted=false;
  for(let i=0;i<source.length;i++){const ch=source[i];if(ch==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(ch===","&&!quoted){row.push(cell.trim());cell="";}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&source[i+1]==="\n")i++;row.push(cell.trim());if(row.some(v=>v!==""))rows.push(row);row=[];cell="";}else cell+=ch;}
  row.push(cell.trim());if(row.some(v=>v!==""))rows.push(row);return rows;
}
function BulkStudentImport({existingNumbers,onClose,onImport}:{existingNumbers:Set<string>;onClose:()=>void;onImport:(rows:Student[])=>void}) {
  const [csv,setCsv]=useState("name,number,college,year,batch\nDemo Student New,009900,Medicine,First,2026");
  const [fileName,setFileName]=useState("");
  const parsed=parseCsvRows(csv);
  const headers=(parsed[0]??[]).map(h=>h.toLowerCase().trim());
  const required=["name","number","college","year","batch"];
  const missing=required.filter(h=>!headers.includes(h));
  const seen=new Set<string>(existingNumbers);
  const valid:Student[]=[];const errors:string[]=[];
  if(parsed.length>1&&missing.length===0){for(let i=1;i<parsed.length;i++){const cells=parsed[i];const get=(key:string)=>cells[headers.indexOf(key)]??"";const number=get("number");const name=get("name");const college=get("college");const year=get("year");const batch=get("batch");if(!name||!number||!college||!year||!batch){errors.push("Row "+(i+1)+": required value missing");continue;}if(seen.has(number)){errors.push("Row "+(i+1)+": duplicate university number");continue;}if(!demoProgrammes.some(p=>p.college.toLowerCase()===college.toLowerCase())){errors.push("Row "+(i+1)+": college not in demo catalogue");continue;}if(!yearLabels.includes(year)){errors.push("Row "+(i+1)+": academic year must be First–Fifth");continue;}seen.add(number);valid.push({id:"ST-"+(Date.now()+i).toString().slice(-8),name,number,college,year,batch,status:"Pending"});}}
  const loadFile=(file?:File)=>{if(!file)return;setFileName(file.name);const reader=new FileReader();reader.onload=()=>setCsv(String(reader.result??""));reader.readAsText(file);};
  return <div className="modal-backdrop"><section className="modal-card wide-modal"><div className="modal-heading"><div><span className="eyebrow">BULK STUDENT REGISTRATION</span><h2>Import student CSV</h2></div><button className="close-btn" onClick={onClose}>×</button></div><div className="identity-warning">Demo preview only. Use a UTF-8 CSV file. Real university data must use the encrypted, reviewed server import workflow—not this browser preview.</div><label>Select CSV file<input type="file" accept=".csv,text/csv" onChange={e=>loadFile(e.target.files?.[0])}/></label>{fileName&&<small className="form-hint">Loaded: {fileName}</small>}<label>Or paste CSV data<textarea rows={8} value={csv} onChange={e=>setCsv(e.target.value)} /></label><div className="import-summary"><b>{parsed.length>0?parsed.length-1:0} data rows</b><span>{valid.length} ready to add</span><span>{errors.length+(missing.length?1:0)} issues</span></div>{missing.length>0&&<div className="identity-warning">Missing required columns: {missing.join(", ")}. Required headers: name, number, college, year, batch.</div>}{errors.length>0&&<div className="import-errors">{errors.slice(0,8).map((e,i)=><small key={i}>{e}</small>)}</div>}<div className="modal-actions"><button className="outline-btn" onClick={onClose}>Cancel</button><button className="primary-btn" disabled={valid.length===0} onClick={()=>onImport(valid)}>Add {valid.length} valid students</button></div></section></div>;
}
function QuestionForm({onClose,onSave}:{onClose:()=>void;onSave:(q:Question)=>void}) {
  const [stem,setStem]=useState("");
  const [subject,setSubject]=useState("Obs and Gyne");
  const [topic,setTopic]=useState("");
  const [source,setSource]=useState("");
  const [explanation,setExplanation]=useState("");
  const [optionCount,setOptionCount]=useState(4);
  const [options,setOptions]=useState(["","","","",""]);
  const [correctOption,setCorrectOption]=useState("A");
  const keys=["A","B","C","D","E"];
  return <div className="modal-backdrop"><form className="modal-card wide-modal" onSubmit={e=>{e.preventDefault();onSave({id:"Q-"+Date.now().toString().slice(-5),stem,subject,topic,status:"Draft",source,options:options.slice(0,optionCount),correctOption,explanation});}}>
    <div className="modal-heading"><div><span className="eyebrow">QUESTION AUTHORING</span><h2>Create question draft</h2></div><button type="button" className="close-btn" onClick={onClose}>×</button></div>
    <label>Question text<textarea required minLength={10} value={stem} onChange={e=>setStem(e.target.value)} placeholder="Enter the clinical question stem..." /></label>
    <div className="form-grid"><label>Subject<select value={subject} onChange={e=>setSubject(e.target.value)}><option>Obs and Gyne</option><option>Internal Medicine</option><option>Surgery</option><option>Pediatrics</option><option>Pharmacology</option></select></label><label>Topic<input required value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Obstetrics"/></label></div>
    <div className="options-editor-heading"><b>Answer options</b><label>Number of options<select value={optionCount} onChange={e=>setOptionCount(Number(e.target.value))}><option value={4}>4 options</option><option value={5}>5 options</option></select></label></div>
    <div className="options-editor">{keys.slice(0,optionCount).map((key,i)=><label key={key}><span>{key}</span><input required value={options[i]} onChange={e=>setOptions(v=>v.map((x,j)=>j===i?e.target.value:x))} placeholder={"Option "+key}/><input aria-label={"Mark option "+key+" as correct"} type="radio" name="correct-answer" checked={correctOption===key} onChange={()=>setCorrectOption(key)}/></label>)}</div>
    <small className="form-hint">Select the radio button beside the correct answer.</small>
    <label>Answer explanation<textarea value={explanation} onChange={e=>setExplanation(e.target.value)} placeholder="Explain why the selected answer is correct..." /></label>
    <label>Source reference<input required value={source} onChange={e=>setSource(e.target.value)} placeholder="Book, guideline, edition and page or URL"/></label>
    <div className="identity-warning">This saves a draft only. A different authorized reviewer must approve it before it can be used in an examination.</div>
    <div className="modal-actions"><button type="button" className="outline-btn" onClick={onClose}>Cancel</button><button className="primary-btn" type="submit">Save draft</button></div>
  </form></div>;
}
function ExamForm({onClose,onSave}:{onClose:()=>void;onSave:(e:Exam)=>void}) {
  const [title,setTitle]=useState("");
  const [subject,setSubject]=useState("Obs and Gyne");
  const [date,setDate]=useState("2026-12-20");
  const [time,setTime]=useState("09:00");
  const [selectionMode,setSelectionMode]=useState<"Fixed"|"Random">("Random");
  const [maxAttempts,setMaxAttempts]=useState(1);
  const [randomizeQuestions,setRandomizeQuestions]=useState(true);
  const [randomizeOptions,setRandomizeOptions]=useState(true);
  return <div className="modal-backdrop"><form className="modal-card wide-modal" onSubmit={e=>{e.preventDefault();onSave({id:"EX-"+Date.now().toString().slice(-5),title,subject,date:date+" · "+time,duration:"2 hours",status:"Draft",selectionMode,maxAttempts,randomizeQuestions,randomizeOptions});}}>
    <div className="modal-heading"><div><span className="eyebrow">EXAMINATION SETUP</span><h2>Create examination draft</h2></div><button type="button" className="close-btn" onClick={onClose}>×</button></div>
    <label>Examination title<input required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Final Examination"/></label>
    <label>Course / subject<select value={subject} onChange={e=>setSubject(e.target.value)}><option>Obs and Gyne</option><option>Internal Medicine</option><option>Surgery</option><option>Pediatrics</option></select></label>
    <div className="form-grid"><label>Exam date<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Start time<input required type="time" value={time} onChange={e=>setTime(e.target.value)}/></label></div>
    <div className="form-grid"><label>Question selection<select value={selectionMode} onChange={e=>setSelectionMode(e.target.value as "Fixed"|"Random")}><option>Random</option><option>Fixed</option></select></label><label>Maximum attempts<input type="number" min={1} max={20} value={maxAttempts} onChange={e=>setMaxAttempts(Number(e.target.value))}/></label></div>
    <div className="toggle-options"><label><input type="checkbox" checked={randomizeQuestions} onChange={e=>setRandomizeQuestions(e.target.checked)}/> Randomize question order</label><label><input type="checkbox" checked={randomizeOptions} onChange={e=>setRandomizeOptions(e.target.checked)}/> Randomize option order</label></div>
    <div className="exam-defaults"><b>University exam rules</b><span>200 MCQs</span><span>120 minutes</span><span>0.5 mark / correct</span><span>No negative marking</span></div>
    <div className="identity-warning">Draft only. Activation requires exactly 200 approved questions, a valid course offering, academic assignment and an available examination window.</div>
    <div className="modal-actions"><button type="button" className="outline-btn" onClick={onClose}>Cancel</button><button className="primary-btn" type="submit">Save exam draft</button></div>
  </form></div>;
}


