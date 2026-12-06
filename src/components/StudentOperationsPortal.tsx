import { useCallback, useEffect, useState } from "react";
import { studentApi, type AcademicProfile, type AvailableExamination, type PublishedStudentResult } from "../lib/api";
import RealExam from "./RealExam";
import "./StudentOperationsPortal.css";

export default function StudentOperationsPortal({ onSignOut }: { onSignOut: () => void }) {
  const [profile, setProfile] = useState<AcademicProfile | null>(null);
  const [exams, setExams] = useState<AvailableExamination[]>([]);
  const [results, setResults] = useState<PublishedStudentResult[]>([]);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadPortal = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [academic, available, published] = await Promise.all([
        studentApi.academicProfile(),
        studentApi.examinations(),
        studentApi.results()
      ]);
      setProfile(academic);
      setExams(available);
      setResults(published);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "STUDENT_PORTAL_UNAVAILABLE");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  if (activeExamId) return <RealExam examinationId={activeExamId} onExit={() => setActiveExamId(null)} />;
  return <main className="student-live-portal">
    <header>
      <div className="student-live-brand">
        <img src="/assets/elrazi-logo.webp" alt="Elrazi University crest" />
        <div><span>ELRAZI UNIVERSITY</span><h1>Student examination portal</h1><p>Secure access to your academic examinations</p></div>
      </div>
      <div className="student-live-header-actions"><span className="student-live-session"><i /> University session</span><button type="button" onClick={() => void loadPortal(true)} disabled={loading || refreshing}>{refreshing ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={onSignOut}>Sign out</button></div>
    </header>
    {loading && <section className="student-live-state" role="status" aria-live="polite">Loading your verified academic profile and examination eligibility…</section>}
    {error && <section className="student-live-error" role="alert"><div><strong>We could not load your portal.</strong><p>{error === "AUTHENTICATION_REQUIRED" ? "Your university sign-in session has expired. Sign out and sign in again with your approved Elrazi account." : error}</p></div><button type="button" onClick={() => void loadPortal()} disabled={loading}>{loading ? "Trying…" : "Try again"}</button></section>}
    {!loading && profile && <>
      <section className="student-live-profile"><div><span>STUDENT NUMBER</span><strong>{profile.student_number}</strong></div><div><span>ACADEMIC STATUS</span><strong>{profile.academic_status}</strong></div><div><span>PROGRAMME</span><strong>{profile.programme_name_en ?? profile.programme_name_ar ?? "—"}</strong></div><div><span>ACADEMIC YEAR</span><strong>{profile.current_academic_year ?? "—"}</strong></div><div><span>SEMESTER</span><strong>{profile.current_semester ?? "—"}</strong></div></section>
      <section className="student-live-exams"><div className="student-live-heading"><div><h2>My examinations</h2><p>Only exams for which the server confirms your eligibility are listed.</p></div><span>{exams.length} available</span></div>
        {exams.length === 0 ? <div className="student-live-state">No examinations are currently assigned to your verified course registrations.</div> : exams.map((exam) => <article key={exam.id}><div><h3>{exam.title}</h3><p>{exam.course_name} · {exam.duration_seconds / 60} minutes · {exam.max_attempts} maximum attempts</p><small>{exam.opens_at ? "Opens " + new Date(exam.opens_at).toLocaleString() : "Opening time not set"}{exam.closes_at ? " · Closes " + new Date(exam.closes_at).toLocaleString() : ""}</small></div><div className="student-live-exam-action"><span className={"student-live-status " + exam.status.toLowerCase()}>{exam.status}</span><small>{exam.attempts_remaining} attempts remaining</small><button disabled={exam.status !== "OPEN" || exam.attempts_remaining < 1} onClick={() => setActiveExamId(exam.id)}>Start / resume exam</button></div></article>)}
      </section>
      <section className="student-live-results">
        <div className="student-live-heading"><div><h2>My published results</h2><p>Results appear here only after formal university approval and publication.</p></div><span>{results.length} records</span></div>
        {results.length === 0 ? <div className="student-live-state">No results have been published to your account yet.</div> : <div className="student-live-results-table"><table><thead><tr><th>Examination</th><th>Course</th><th>Academic year</th><th>Attempt</th><th>Score</th><th>Grade</th><th>Published</th></tr></thead><tbody>{results.map(result => <tr key={result.attemptId}><td><strong>{result.examinationTitle}</strong></td><td>{result.courseCode}<small>{result.courseName}</small></td><td>{result.academicYear}<small>{result.semesterName}</small></td><td>{result.attemptNumber}</td><td>{result.score.toFixed(2)}%</td><td><strong>{result.grade}</strong></td><td>{new Date(result.publishedAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>}
      </section>
      <p className="student-live-privacy">Only officially published results are visible here. Answer keys, explanations, other students' marks and unpublished results remain private.</p>
    </>}
  </main>;
}
