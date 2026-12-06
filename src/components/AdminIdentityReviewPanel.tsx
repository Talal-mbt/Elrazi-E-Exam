import { useCallback, useEffect, useState } from "react";
import { adminApi, type IdentityReviewCase } from "../lib/api";
import "./AdminIdentityReviewPanel.css";

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en", {
    dateStyle: "medium", timeStyle: "short"
  }).format(date);
}

function statusLabel(status: IdentityReviewCase["status"]) {
  return status === "IN_REVIEW" ? "In review" : status === "NEEDS_RESUBMISSION" ? "Needs resubmission" : "Pending";
}

export default function AdminIdentityReviewPanel() {
  const [items, setItems] = useState<IdentityReviewCase[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyCase, setBusyCase] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async (nextPage = page) => {
    setLoading(true);
    setError("");
    try {
      const result = await adminApi.listIdentityCases(nextPage);
      setItems(result.items);
      setHasMore(result.hasMore);
      setPage(nextPage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "IDENTITY_QUEUE_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { void load(0); }, []);

  async function decide(item: IdentityReviewCase, nextStatus: "IN_REVIEW" | "APPROVED" | "REJECTED" | "NEEDS_RESUBMISSION" | "PENDING") {
    const reason = reasons[item.caseId]?.trim() ?? "";
    if ((nextStatus === "REJECTED" || nextStatus === "NEEDS_RESUBMISSION") && reason.length < 5) {
      setError("Enter a reason of at least five characters before requesting resubmission or rejecting a case.");
      return;
    }
    setBusyCase(item.caseId);
    setError("");
    setNotice("");
    try {
      await adminApi.decideIdentityCase(item.caseId, {
        expectedStatus: item.status,
        nextStatus,
        reason
      });
      setNotice(nextStatus === "APPROVED"
        ? "Identity case approved and linked to the matching university student number."
        : nextStatus === "IN_REVIEW" ? "Case moved into your review queue."
        : nextStatus === "PENDING" ? "Case returned to the pending queue."
        : nextStatus === "REJECTED" ? "Identity case rejected with an audit reason."
        : "Resubmission requested.");
      await load(page);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "IDENTITY_DECISION_FAILED";
      setError(code === "STUDENT_LINK_REQUIRED"
        ? "This submission could not be matched to an existing student record. Link or correct the student record before approval."
        : code === "IDENTITY_CASE_STATE_CONFLICT"
        ? "Another reviewer changed this case. Refresh the queue before taking another action."
        : code);
    } finally {
      setBusyCase("");
    }
  }

  return <section className="identity-review-workspace">
    <header className="identity-review-header">
      <div><span>IDENTITY & ACCESS CONTROL</span><h2>Identity verification queue</h2><p>Review case status and make audited decisions within your assigned college or department scope.</p></div>
      <button type="button" onClick={() => void load(page)} disabled={loading || Boolean(busyCase)}>{loading ? "Refreshing…" : "Refresh queue"}</button>
    </header>
    <div className="identity-review-privacy"><strong>Privacy protection</strong><p>This queue shows only the student number, case status and submission date. Identity documents and evidence are not exposed in this list.</p></div>
    {notice && <div className="identity-review-notice" role="status">{notice}</div>}
    {error && <div className="identity-review-error" role="alert">{error}<button type="button" onClick={() => void load(page)} disabled={loading}>Retry</button></div>}
    {loading ? <div className="identity-review-state" role="status">Loading cases in your authorized review scope…</div>
      : items.length === 0 ? <div className="identity-review-state"><strong>No cases in this review queue</strong><p>There are no pending identity cases in the scope assigned to your account.</p></div>
      : <div className="identity-review-list">
        {items.map((item) => <article className="identity-review-card" key={item.caseId}>
          <div className="identity-review-card-top">
            <div><span>STUDENT NUMBER</span><strong>{item.studentNumber || "Not linked"}</strong><small>Submitted {formatDate(item.submittedAt)}</small></div>
            <span className={"identity-review-status " + item.status.toLowerCase().replaceAll("_", "-")}>{statusLabel(item.status)}</span>
          </div>
          <div className="identity-review-actions">
            {item.status === "PENDING" && <button type="button" onClick={() => void decide(item, "IN_REVIEW")} disabled={Boolean(busyCase)}>Start review</button>}
            {item.status === "NEEDS_RESUBMISSION" && <button type="button" onClick={() => void decide(item, "PENDING")} disabled={Boolean(busyCase)}>Return to pending</button>}
            {item.status === "IN_REVIEW" && <>
              <label>Decision reason
                <input value={reasons[item.caseId] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [item.caseId]: event.target.value }))} placeholder="Required for rejection or resubmission" maxLength={1000}/>
              </label>
              <div className="identity-review-buttons">
                <button type="button" className="approve" onClick={() => void decide(item, "APPROVED")} disabled={Boolean(busyCase)}>Approve & link</button>
                <button type="button" onClick={() => void decide(item, "NEEDS_RESUBMISSION")} disabled={Boolean(busyCase)}>Request resubmission</button>
                <button type="button" className="reject" onClick={() => void decide(item, "REJECTED")} disabled={Boolean(busyCase)}>Reject</button>
              </div>
            </>}
            {busyCase === item.caseId && <small role="status">Saving audited decision…</small>}
          </div>
        </article>)}
      </div>}
    <footer className="identity-review-pagination">
      <span>Page {page + 1} · {items.length} cases shown</span>
      <div><button type="button" onClick={() => void load(Math.max(0, page - 1))} disabled={loading || page === 0 || Boolean(busyCase)}>Previous</button><button type="button" onClick={() => void load(page + 1)} disabled={loading || !hasMore || Boolean(busyCase)}>Next</button></div>
    </footer>
  </section>;
}
