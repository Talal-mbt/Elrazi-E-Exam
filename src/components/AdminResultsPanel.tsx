import { useEffect, useState } from "react";
import { adminApi } from "../lib/api";
import "./AdminResultsPanel.css";

type ResultPayload = Awaited<ReturnType<typeof adminApi.examinationResults>>;

type Props = { examinationId: string; onBack?: () => void };

export default function AdminResultsPanel({ examinationId, onBack }: Props) {
  const [data, setData] = useState<ResultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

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
  }, [examinationId, refreshKey]);

  return <section className="admin-results">
    <header className="admin-results-header">
      <div><span>ELRAZI CONTROL CENTER · PRIVATE REPORT</span><h2>Examination results</h2><p>Visible only to staff with scoped result.read permission after exam closure and completed grading.</p></div>
      {onBack && <button onClick={onBack}>Back</button>}
    </header>
    {loading && <div className="admin-results-state">Loading authorized results…</div>}
    {!loading && error && <div className="admin-results-error" role="alert">{error === "RESULTS_NOT_READY" ? "Results remain locked until the examination is closed and every submitted attempt is graded." : error}</div>}
    {!loading && data && <>
      <div className="admin-results-exam"><div><span>EXAMINATION</span><strong>{data.examination.title}</strong></div><div><span>STATUS</span><strong>{data.examination.status}</strong></div></div>
      <div className="admin-results-workflow">
        <div><strong>Result release workflow</strong><p>Close the exam, finish grading all submitted attempts, then publish results using the separate approval permission.</p></div>
        {data.readiness.inProgress > 0 && <p className="admin-results-blocked">{data.readiness.inProgress} attempt(s) are still in progress. Results cannot be published yet.</p>}
        {data.readiness.awaitingGrading > 0 && <button type="button" disabled={busy || data.readiness.inProgress > 0} onClick={async () => {
          setBusy(true); setError(""); setNotice("");
          try { const result = await adminApi.gradePendingAttempts(examinationId); setNotice(`Graded ${result.graded} attempt(s). ${result.remaining} remain in the queue.`); setRefreshKey(value => value + 1); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "BULK_GRADING_FAILED"); }
          finally { setBusy(false); }
        }}>{busy ? "Grading…" : "Grade next batch (up to 250)"}</button>}
        {data.publication.isPublished ? <div className="admin-results-published"><strong>Published to students</strong><span>{data.publication.publishedAt ? new Date(data.publication.publishedAt).toLocaleString() : "Publication recorded"}</span></div>
          : <button type="button" disabled={busy || data.readiness.inProgress > 0 || data.readiness.awaitingGrading > 0 || data.readiness.graded === 0} onClick={async () => {
            if (!window.confirm("Approve and publish these results to eligible students? This action is audited.")) return;
            setBusy(true); setError(""); setNotice("");
            try { await adminApi.publishExaminationResults(examinationId); setNotice("Results have been published to eligible student accounts."); setRefreshKey(value => value + 1); }
            catch (cause) { setError(cause instanceof Error ? cause.message : "RESULT_PUBLICATION_FAILED"); }
            finally { setBusy(false); }
          }}>{busy ? "Publishing…" : "Approve and publish results"}</button>}
      </div>
      {notice && <div className="admin-results-notice" role="status">{notice}</div>}
      {error && !loading && <div className="admin-results-error" role="alert">{error}</div>}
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
