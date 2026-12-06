import { useEffect, useState } from "react";
import { adminApi, type AdminStudentDetail } from "../lib/api";
import "./AdminStudentRecordDrawer.css";

const pretty = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());

export default function AdminStudentRecordDrawer({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const [record, setRecord] = useState<AdminStudentDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [actionEvent, setActionEvent] = useState<string | null>(null);
  const [effectiveOn, setEffectiveOn] = useState(new Date().toISOString().slice(0, 10));
  const [reasonCode, setReasonCode] = useState("ADMIN_APPROVED");
  const [reason, setReason] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventError, setEventError] = useState("");
  const [eventNotice, setEventNotice] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    adminApi.getStudent(studentId).then(value => { if (active) setRecord(value); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "STUDENT_RECORD_UNAVAILABLE"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId, refreshKey]);

  const availableEvents = (() => {
    if (!record?.canManage) return [];
    const options: Record<string, string[]> = {
      PENDING: ["ADMITTED"],
      ACTIVE: ["PROMOTED", "REPEATED", "FROZEN", "WITHDRAWN"],
      SUSPENDED: ["REACTIVATED", "WITHDRAWN"]
    };
    if (record.programmeDurationYears && record.academicYearLevel &&
        record.academicYearLevel >= record.programmeDurationYears) options.ACTIVE.push("GRADUATED");
    return options[record.academicStatus] ?? [];
  })();

  const submitLifecycleEvent = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!actionEvent || !reason.trim()) return;
    setSavingEvent(true);
    setEventError("");
    setEventNotice("");
    try {
      await adminApi.recordStudentLifecycle(studentId, { eventType: actionEvent, effectiveOn, reasonCode, reason: reason.trim() });
      setEventNotice("Academic lifecycle event recorded and audited.");
      setActionEvent(null);
      setReason("");
      setRefreshKey(value => value + 1);
    } catch (cause) {
      setEventError(cause instanceof Error ? cause.message : "STUDENT_LIFECYCLE_UPDATE_FAILED");
    } finally {
      setSavingEvent(false);
    }
  };

  return <div className="student-record-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="student-record-drawer" role="dialog" aria-modal="true" aria-labelledby="student-record-title">
      <header><div><span>ELRAZI CONTROL CENTER · STUDENT FILE</span><h2 id="student-record-title">Student academic record</h2><p>Examination administration data · authorized scope only</p></div><button type="button" onClick={onClose} aria-label="Close student record">×</button></header>
      {loading ? <div className="student-record-state" role="status">Loading authorized student record…</div>
        : error ? <div className="student-record-state student-record-error" role="alert">{error}<button type="button" onClick={onClose}>Close</button></div>
        : record ? <>
          <div className="student-record-identity"><div><small>University number</small><strong>{record.studentNumber}</strong></div><span className={"student-record-status " + record.academicStatus.toLowerCase()}>{pretty(record.academicStatus)}</span></div>
          <div className="student-record-grid">
            <article><small>College</small><strong>{record.collegeName || "Not assigned"}</strong></article>
            <article><small>Department</small><strong>{record.departmentName || "Not assigned"}</strong></article>
            <article><small>Programme</small><strong>{record.programmeName || "Not assigned"}</strong></article>
            <article><small>Cohort</small><strong>{record.cohortName || record.cohortCode || "Not assigned"}</strong></article>
            <article><small>Current year</small><strong>{record.academicYearLevel ? "Year " + record.academicYearLevel : "Not set"}</strong></article>
            <article><small>Identity review</small><strong>{pretty(record.identityStatus)}</strong></article>
            <article><small>Admission date</small><strong>{record.admittedOn || "Not recorded"}</strong></article>
            <article><small>Registration source</small><strong>{pretty(record.registrationMethod)}</strong></article>
          </div>
          <section className="student-record-section"><h3>Course registrations <span>{record.registrations.length}</span></h3>
            {record.registrations.length ? <div className="student-record-table"><table><thead><tr><th>Course</th><th>Academic year</th><th>Semester</th><th>Status</th></tr></thead><tbody>{record.registrations.map((course,index)=><tr key={course.courseCode + course.academicYear + course.semesterName + index}><td><strong>{course.courseCode}</strong><small>{course.courseName}</small></td><td>{course.academicYearLevel ? "Year " + course.academicYearLevel : "—"}</td><td>{course.academicYear}<small>{course.semesterName}</small></td><td>{pretty(course.status)}</td></tr>)}</tbody></table></div>
              : <p className="student-record-muted">No course registrations are recorded.</p>}
          </section>
          {record.canManage && <section className="student-record-lifecycle-actions">
            <div><strong>Academic lifecycle actions</strong><p>Every change requires a reason and is saved to the permanent academic event history.</p></div>
            <div className="student-record-action-buttons">{availableEvents.map(kind => <button type="button" key={kind} onClick={() => { setActionEvent(kind); setReasonCode(kind + "_APPROVED"); setEffectiveOn(new Date().toISOString().slice(0, 10)); setReason(""); setEventError(""); }}>{pretty(kind)}</button>)}</div>
            {actionEvent && <form className="student-record-event-form" onSubmit={submitLifecycleEvent}>
              <h4>Record {pretty(actionEvent)}</h4>
              <label>Effective date<input type="date" required value={effectiveOn} onChange={event => setEffectiveOn(event.target.value)} /></label>
              <label>Reason code<input required minLength={2} maxLength={40} pattern="[A-Z0-9_]+" value={reasonCode} onChange={event => setReasonCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))} /></label>
              <label>Administrative reason<textarea required minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Enter the approved decision reference and reason" /></label>
              {eventError && <p className="student-record-event-error" role="alert">{eventError}</p>}
              <div><button type="button" onClick={() => setActionEvent(null)}>Cancel</button><button type="submit" disabled={savingEvent || reason.trim().length < 5}>{savingEvent ? "Saving…" : "Confirm and record"}</button></div>
            </form>}
            {eventNotice && <p className="student-record-event-success" role="status">{eventNotice}</p>}
          </section>}
          <section className="student-record-section"><h3>Academic lifecycle <span>{record.events.length}</span></h3>
            {record.events.length ? <ol className="student-record-timeline">{record.events.map((event,index)=><li key={event.eventType + event.effectiveOn + index}><strong>{pretty(event.eventType)}</strong><time>{event.effectiveOn}</time><p>{event.previousStatus && event.newStatus ? pretty(event.previousStatus) + " → " + pretty(event.newStatus) : event.previousYearLevel && event.newYearLevel ? "Year " + event.previousYearLevel + " → Year " + event.newYearLevel : event.reasonCode ? pretty(event.reasonCode) + (event.reason ? " · " + event.reason : "") : "Academic record event"}</p></li>)}</ol>
              : <p className="student-record-muted">No academic lifecycle events are recorded.</p>}
          </section>
          <p className="student-record-privacy">Private identity fields and uploaded evidence are intentionally excluded from this examination operations view.</p>
        </> : null}
    </section>
  </div>;
}
