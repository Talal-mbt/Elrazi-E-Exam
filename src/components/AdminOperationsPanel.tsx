import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminCourseOffering } from "../lib/api";
import AdminQuestionBank from "./AdminQuestionBank";
import AdminExamManager from "./AdminExamManager";
import AdminResultsPanel from "./AdminResultsPanel";
import "./AdminOperationsPanel.css";

type Mode = "questions" | "exams" | "results";
type ExamRow = { id: string; title: string; status: string; opens_at: string | null; closes_at: string | null; duration_seconds: number; question_count: number; max_attempts: number; selection_mode: string; created_at: string; course_name: string };

export default function AdminOperationsPanel({ mode }: { mode: Mode }) {
  const [offerings, setOfferings] = useState<AdminCourseOffering[]>([]);
  const [offeringId, setOfferingId] = useState("");
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [examId, setExamId] = useState("");
  const [loading, setLoading] = useState(true);
  const [examLoading, setExamLoading] = useState(false);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  const loadOfferings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await adminApi.listCourseOfferings();
      setOfferings(rows);
      setOfferingId((current) => rows.some((row) => row.course_offering_id === current)
        ? current
        : rows[0]?.course_offering_id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "COURSE_OFFERINGS_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadOfferings(); }, [loadOfferings, retryKey]);

  useEffect(() => {
    let active = true;
    setExams([]);
    setExamId("");
    setError("");
    if (!offeringId || mode === "questions") {
      setExamLoading(false);
      return () => { active = false; };
    }
    setExamLoading(true);
    adminApi.listExaminations(offeringId).then((rows) => {
      if (!active) return;
      setExams(rows);
      setExamId(rows[0]?.id ?? "");
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "EXAM_LIST_UNAVAILABLE");
    }).finally(() => {
      if (active) setExamLoading(false);
    });
    return () => { active = false; };
  }, [offeringId, mode, retryKey]);

  const selected = offerings.find((item) => item.course_offering_id === offeringId);
  const courseName = selected ? (selected.course_name_en || selected.course_name_ar) : "";
  return <section className="admin-operations">
    <header className="admin-operations-heading"><div><span>AUTHENTICATED UNIVERSITY API</span><h2>{mode === "questions" ? "Question Bank" : mode === "exams" ? "Examination Management" : "Private Results Review"}</h2><p>All data is loaded from the authorized Elrazi API. Scope is enforced again on the server.</p></div><button type="button" className="admin-operations-refresh" onClick={() => setRetryKey((value) => value + 1)} disabled={loading || examLoading}>{loading || examLoading ? "Refreshing…" : "Refresh data"}</button></header>
    {error && <div className="admin-operations-error" role="alert"><div><strong>Unable to load this workspace.</strong><p>{error}</p></div><button type="button" onClick={() => setRetryKey((value) => value + 1)} disabled={loading || examLoading}>Try again</button></div>}
    {loading ? <div className="admin-operations-empty" role="status">Loading authorized course offerings…</div> : offerings.length === 0 ? <div className="admin-operations-empty">No active course offerings are configured for your assigned scope yet. An authorized academic administrator must configure the official course, semester and cohort mappings before questions or examinations can be managed.</div> : <>
      <label className="admin-operations-selector">Course offering
        <select value={offeringId} onChange={(event) => setOfferingId(event.target.value)}>
          {offerings.map((item) => <option key={item.course_offering_id} value={item.course_offering_id}>{item.college_name_en} · {item.course_name_en} · Year {item.academic_year_level ?? "—"} · {item.semester_name} · {item.cohort_code}</option>)}
        </select>
      </label>
      {selected && <p className="admin-operations-scope">{selected.college_name_en} / {selected.department_name_en} · {selected.academic_year} · {selected.semester_name} · {selected.cohort_name}</p>}
      {mode === "questions" && selected && <AdminQuestionBank key={selected.course_id} courseId={selected.course_id} />}
      {mode === "exams" && selected && <AdminExamManager key={selected.course_offering_id} courseOfferingId={selected.course_offering_id} courseId={selected.course_id} courseName={courseName} />}
      {mode === "results" && selected && <>
        <label className="admin-operations-selector">Examination
          <select value={examId} onChange={(event) => setExamId(event.target.value)} disabled={examLoading || exams.length === 0}>
            {exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title} · {exam.status}</option>)}
          </select>
        </label>
        {examLoading ? <div className="admin-operations-empty" role="status">Loading examinations for this course offering…</div> : exams.length === 0 ? <div className="admin-operations-empty">No examinations exist for this course offering. Create and close an examination before reviewing its results.</div> : examId && <AdminResultsPanel key={examId} examinationId={examId} />}
      </>}
    </>}
  </section>;
}
