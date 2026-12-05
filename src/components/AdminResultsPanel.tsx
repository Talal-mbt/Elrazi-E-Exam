import { useEffect, useState } from "react";
import { adminApi } from "../lib/api";
import "./AdminResultsPanel.css";

type ResultPayload = Awaited<ReturnType<typeof adminApi.examinationResults>>;

type Props = { examinationId: string; onBack?: () => void };

export default function AdminResultsPanel({ examinationId, onBack }: Props) {
  const [data, setData] = useState<ResultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    adminApi.examinationResults(examinationId).then((result) => {
      if (active) setData(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "RESULTS_UNAVAILABLE");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [examinationId]);

  return <section className="admin-results">
    <header className="admin-results-header">
      <div><span>ELRAZI CONTROL CENTER · PRIVATE REPORT</span><h2>Examination results</h2><p>Visible only to staff with scoped result.read permission after exam closure and completed grading.</p></div>
      {onBack && <button onClick={onBack}>Back</button>}
    </header>
    {loading && <div className="admin-results-state">Loading authorized results…</div>}
    {!loading && error && <div className="admin-results-error" role="alert">{error === "RESULTS_NOT_READY" ? "Results remain locked until the examination is closed and every submitted attempt is graded." : error}</div>}
    {!loading && data && <>
      <div className="admin-results-exam"><div><span>EXAMINATION</span><strong>{data.examination.title}</strong></div><div><span>STATUS</span><strong>{data.examination.status}</strong></div></div>
      <div className="admin-results-metrics">
        <article><span>In progress</span><strong>{data.readiness.inProgress}</strong></article>
        <article><span>Awaiting grading</span><strong>{data.readiness.awaitingGrading}</strong></article>
        <article><span>Graded</span><strong>{data.readiness.graded}</strong></article>
      </div>
      {data.results.length === 0 ? <div className="admin-results-state">No graded attempts are available.</div> : <div className="admin-results-table-wrap"><table className="admin-results-table"><thead><tr><th>Student number</th><th>Attempt</th><th>Status</th><th>Score</th><th>Grade</th><th>Submitted</th><th>Graded</th></tr></thead><tbody>{data.results.map((row) => <tr key={row.attempt_id}><td>{row.student_number}</td><td>{row.attempt_number}</td><td>{row.status}</td><td>{row.score.toFixed(2)}%</td><td><strong>{row.grade}</strong></td><td>{row.submitted_at ? new Date(row.submitted_at).toLocaleString() : "—"}</td><td>{row.graded_at ? new Date(row.graded_at).toLocaleString() : "—"}</td></tr>)}</tbody></table></div>}
      <p className="admin-results-note">This report is private to authorized staff. The student portal exposes only a submission receipt, never scores, grades or answer keys.</p>
    </>}
  </section>;
}
