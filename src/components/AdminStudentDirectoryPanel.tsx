import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminStudentRecord } from "../lib/api";
import "./AdminStudentDirectoryPanel.css";
import AdminStudentRecordDrawer from "./AdminStudentRecordDrawer";

const statusOptions = [
  { value: "", label: "All statuses" },
  { value: "ACTIVE", label: "Active" },
  { value: "PENDING", label: "Pending" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "GRADUATED", label: "Graduated" },
  { value: "WITHDRAWN", label: "Withdrawn" }
];

function labelStatus(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AdminStudentDirectoryPanel() {
  const [items, setItems] = useState<AdminStudentRecord[]>([]);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

  const load = useCallback(async (nextPage = page, nextSearch = search, nextStatus = status) => {
    setLoading(true);
    setError("");
    try {
      const result = await adminApi.listStudents({ search: nextSearch, status: nextStatus, page: nextPage });
      setItems(result.items);
      setHasMore(result.hasMore);
      setPage(nextPage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "STUDENT_DIRECTORY_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => { void load(0, "", ""); }, []);

  function applySearch() {
    const next = searchDraft.trim();
    setSearch(next);
    void load(0, next, status);
  }

  function changeStatus(value: string) {
    setStatus(value);
    void load(0, search, value);
  }

  return <section className="student-directory">
    <header className="student-directory-header">
      <div><span>STUDENT RECORDS · EXAMINATION SCOPE</span><h2>Student directory</h2><p>Browse student identifiers and exam-eligibility metadata within your assigned college or department.</p></div>
      <button type="button" onClick={() => void load(page)} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
    </header>
    <div className="student-directory-privacy"><strong>Data minimization</strong><p>This directory does not expose encrypted student names, national identifiers, identity evidence or private profile fields. It is limited to records needed for examination administration.</p></div>
    <div className="student-directory-filters">
      <form onSubmit={(event) => { event.preventDefault(); applySearch(); }}>
        <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search student number, cohort, programme or college" aria-label="Search students"/>
        <button type="submit" disabled={loading}>Search</button>
      </form>
      <label>Status<select value={status} onChange={(event) => changeStatus(event.target.value)}>{statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <button type="button" className="student-directory-clear" onClick={() => { setSearchDraft(""); setSearch(""); setStatus(""); void load(0, "", ""); }} disabled={loading}>Clear filters</button>
    </div>
    {error && <div className="student-directory-error" role="alert">{error}<button type="button" onClick={() => void load(page)}>Retry</button></div>}
    <div className="student-directory-table-wrap">
      <table><thead><tr><th>University number</th><th>College / programme</th><th>Department</th><th>Cohort</th><th>Year</th><th>Academic status</th></tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={6} className="student-directory-empty">Loading students in your authorized scope…</td></tr>
            : items.length === 0 ? <tr><td colSpan={6} className="student-directory-empty">No student records match this search in your assigned scope.</td></tr>
            : items.map(student => <tr key={student.studentId}>
              <td><button type="button" className="student-directory-open-record" onClick={() => setSelectedStudentId(student.studentId)}>{student.studentNumber}<span>View record</span></button></td>
              <td>{student.collegeName || "—"}<small>{student.programmeName || "Programme not configured"}</small></td>
              <td>{student.departmentName || "—"}</td>
              <td>{student.cohortName || student.cohortCode || "—"}</td>
              <td>{student.academicYearLevel ? "Year " + student.academicYearLevel : "—"}</td>
              <td><span className={"student-directory-status " + student.academicStatus.toLowerCase()}>{labelStatus(student.academicStatus)}</span></td>
            </tr>)}
        </tbody>
      </table>
    </div>
    {selectedStudentId && <AdminStudentRecordDrawer studentId={selectedStudentId} onClose={() => setSelectedStudentId(null)} />}\n    <footer className="student-directory-pagination"><span>Page {page + 1} · {items.length} records shown</span><div><button type="button" onClick={() => void load(Math.max(0, page - 1))} disabled={loading || page === 0}>Previous</button><button type="button" onClick={() => void load(page + 1)} disabled={loading || !hasMore}>Next</button></div></footer>
  </section>;
}
