import { useEffect, useState } from "react";
import { studentApi, type AcademicProfile, type AvailableExamination } from "../lib/api";
import RealExam from "./RealExam";
import "./StudentOperationsPortal.css";

export default function StudentOperationsPortal({ onAdmin }: { onAdmin: () => void }) {
  const [profile, setProfile] = useState<AcademicProfile | null>(null);
  const [exams, setExams] = useState<AvailableExamination[]>([]);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([studentApi.academicProfile(), studentApi.examinations()])
      .then(([academic, available]) => {
        if (!active) return;
        setProfile(academic);
        setExams(available);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "STUDENT_PORTAL_UNAVAILABLE");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (activeExamId) return <RealExam examinationId={activeExamId} onExit={() => setActiveExamId(null)} />;
  return <main className="student-live-portal">
    <header>
      <div className="student-live-brand">
        <img src="/assets/elrazi-logo.webp" alt="Elrazi University crest" />
        <div><span>ELRAZI UNIVERSITY</span><h1>Student examination portal</h1><p>Secure access to your academic examinations</p></div>
      </div>
      <div className="student-live-header-actions"><span className="student-live-session"><i /> University session</span><button onClick={onAdmin}>Control Center <b>↗</b></button></div>
    </header>
    {loading && <section className="student-live-state">Loading your verified academic profile and examination eligibility…</section>}
    {error && <section className="student-live-error" role="alert">{error === "AUTHENTICATION_REQUIRED" ? "Your university sign-in session is missing. Sign in through the approved university identity provider." : error}</section>}
    {!loading && profile && <>
      <section className="student-live-profile"><div><span>STUDENT NUMBER</span><strong>{profile.student_number}</strong></div><div><span>ACADEMIC STATUS</span><strong>{profile.academic_status}</strong></div><div><span>PROGRAMME</span><strong>{profile.programme_name_en ?? profile.programme_name_ar ?? "—"}</strong></div><div><span>ACADEMIC YEAR</span><strong>{profile.current_academic_year ?? "—"}</strong></div><div><span>SEMESTER</span><strong>{profile.current_semester ?? "—"}</strong></div></section>
      <section className="student-live-exams"><div className="student-live-heading"><div><h2>My examinations</h2><p>Only exams for which the server confirms your eligibility are listed.</p></div><span>{exams.length} available</span></div>
        {exams.length === 0 ? <div className="student-live-state">No examinations are currently assigned to your verified course registrations.</div> : exams.map((exam) => <article key={exam.id}><div><h3>{exam.title}</h3><p>{exam.course_name} · {exam.duration_seconds / 60} minutes · {exam.max_attempts} maximum attempts</p><small>{exam.opens_at ? "Opens " + new Date(exam.opens_at).toLocaleString() : "Opening time not set"}{exam.closes_at ? " · Closes " + new Date(exam.closes_at).toLocaleString() : ""}</small></div><div className="student-live-exam-action"><span className={"student-live-status " + exam.status.toLowerCase()}>{exam.status}</span><small>{exam.attempts_remaining} attempts remaining</small><button disabled={exam.status !== "OPEN" || exam.attempts_remaining < 1} onClick={() => setActiveExamId(exam.id)}>Start / resume exam</button></div></article>)}
      </section>
      <p className="student-live-privacy">The student portal never displays marks, grades, answer keys or examination results. After submission, only a receipt is shown.</p>
    </>}
  </main>;
}
