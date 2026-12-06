import { useEffect, useMemo, useState } from "react";
import { adminApi, type AdminCourseOffering } from "../lib/api";
import "./AdminAcademicStructurePanel.css";

export default function AdminAcademicStructurePanel() {
  const [items, setItems] = useState<AdminCourseOffering[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      setItems(await adminApi.listCourseOfferings());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ACADEMIC_CATALOGUE_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => [
      item.college_name_ar, item.college_name_en, item.department_name_ar, item.department_name_en,
      item.course_code, item.course_name_ar, item.course_name_en, item.academic_year,
      item.semester_name, item.cohort_code, item.cohort_name, item.programme_name
    ].filter(Boolean).join(" ").toLowerCase().includes(term));
  }, [items, search]);

  const colleges = new Set(filtered.map(item => item.college_name_en)).size;
  const departments = new Set(filtered.map(item => item.department_name_en)).size;
  const courses = new Set(filtered.map(item => item.course_id)).size;
  const cohorts = new Set(filtered.map(item => item.cohort_code)).size;

  return <section className="academic-catalogue">
    <header className="academic-catalogue-header">
      <div><span>ACADEMIC CATALOGUE · AUTHORIZED SCOPE</span><h2>Academic structure</h2><p>Read-only view of active course offerings available to your assigned examination-management scope.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing…" : "Refresh catalogue"}</button>
    </header>
    <div className="academic-catalogue-notice"><strong>Scope and data integrity</strong><p>This view is sourced from the university database, not preview records. It shows only course offerings your staff account is authorized to manage for examinations. Creating or editing official academic structures remains restricted to a separately authorized workflow.</p></div>
    {error && <div className="academic-catalogue-error" role="alert">{error}<button type="button" onClick={() => void load()}>Retry</button></div>}
    {loading ? <div className="academic-catalogue-empty" role="status">Loading authorized academic catalogue…</div>
      : items.length === 0 ? <div className="academic-catalogue-empty"><strong>No course offerings are available in your assigned scope.</strong><p>Ask the authorized academic administrator to configure colleges, departments, programmes, cohorts, semesters, courses and course registrations.</p></div>
      : <>
        <div className="academic-catalogue-metrics">
          <article><span>Colleges</span><strong>{colleges}</strong></article>
          <article><span>Departments</span><strong>{departments}</strong></article>
          <article><span>Courses</span><strong>{courses}</strong></article>
          <article><span>Cohorts</span><strong>{cohorts}</strong></article>
        </div>
        <div className="academic-catalogue-search"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search college, department, course, semester or cohort" aria-label="Search academic catalogue"/><span>{filtered.length} offerings</span></div>
        <div className="academic-catalogue-table-wrap"><table><thead><tr><th>College</th><th>Department</th><th>Course</th><th>Year level</th><th>Academic year / semester</th><th>Cohort</th></tr></thead><tbody>
          {filtered.length === 0 ? <tr><td colSpan={6} className="academic-catalogue-empty">No offerings match this search.</td></tr>
            : filtered.map(item => <tr key={item.course_offering_id}>
              <td>{item.college_name_en}<small>{item.college_name_ar}</small></td>
              <td>{item.department_name_en}<small>{item.department_name_ar}</small></td>
              <td><strong>{item.course_code}</strong><small>{item.course_name_en || item.course_name_ar}</small></td>
              <td>{item.academic_year_level ? "Year " + item.academic_year_level : "—"}</td>
              <td>{item.academic_year}<small>{item.semester_name}</small></td>
              <td>{item.cohort_name}<small>{item.cohort_code}</small></td>
            </tr>)}
        </tbody></table></div>
      </>}
  </section>;
}
