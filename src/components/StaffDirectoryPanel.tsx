import { useCallback, useEffect, useState } from "react";
import { adminApi, type AdminStaffDetail, type AdminStaffRecord } from "../lib/api";
import "./StaffDirectoryPanel.css";

const statusLabel: Record<string, string> = {
  ACTIVE: "Active", INVITED: "Invited", LOCKED: "Locked", DISABLED: "Disabled"
};

export default function StaffDirectoryPanel() {
  const [items, setItems] = useState<AdminStaffRecord[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);\n  const [selected, setSelected] = useState<AdminStaffDetail | null>(null);\n  const [detailLoading, setDetailLoading] = useState(false);\n  const [detailError, setDetailError] = useState("");\n\n  const viewStaff = async (staffId: string) => {\n    setSelected(null); setDetailError(""); setDetailLoading(true);\n    try { setSelected(await adminApi.getStaff(staffId)); }\n    catch (cause) { setDetailError(cause instanceof Error ? cause.message : "STAFF_DETAIL_UNAVAILABLE"); }\n    finally { setDetailLoading(false); }\n  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await adminApi.listStaff({ search, status, offset });
      setItems(result.items);
      setHasMore(result.hasMore);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "STAFF_DIRECTORY_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, [search, status, offset, reload]);

  useEffect(() => { void load(); }, [load]);

  return <section className="staff-directory">
    <header className="staff-directory-head">
      <div><span>AUTHENTICATED UNIVERSITY API</span><h2>Staff directory</h2><p>Live staff accounts visible within your assigned college and department scope.</p></div>
      <button type="button" onClick={() => setReload(value => value + 1)} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
    </header>
    <div className="staff-directory-filters">
      <input aria-label="Search staff" value={search} onChange={event => { setSearch(event.target.value); setOffset(0); }} placeholder="Search by name or email" maxLength={120}/>
      <select aria-label="Filter by account status" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
        <option value="">All account statuses</option><option value="ACTIVE">Active</option><option value="INVITED">Invited</option><option value="LOCKED">Locked</option><option value="DISABLED">Disabled</option>
      </select>
    </div>
    {detailLoading && <div className="staff-directory-empty" role="status">Loading staff account details…</div>}
    {detailError && <div className="staff-directory-error" role="alert">Unable to load account details: {detailError}</div>}
    {selected && <section className="staff-detail-card"><header><div><strong>{selected.displayName || "Unnamed staff member"}</strong><small>{selected.email || "No email recorded"} · {selected.staffId}</small></div><button type="button" onClick={() => setSelected(null)}>Close details</button></header><div className="staff-detail-meta"><span>Account: <b>{statusLabel[selected.accountStatus]}</b></span><span>MFA: <b>{selected.mfaEnabled ? "Enabled" : "Not enrolled"}</b></span><span>Staff record: <b>{selected.isActive ? "Active" : "Inactive"}</b></span></div><h3>Role assignments visible in your scope</h3>{selected.assignments.length ? selected.assignments.map((assignment,index)=><article key={assignment.roleCode+index}><strong>{assignment.roleCode}</strong><small>College: {assignment.collegeId || "University-wide"} · Department: {assignment.departmentId || "All departments"}</small><p>{assignment.permissions.join(", ") || "No permissions listed"}</p></article>) : <p>No role assignments in your authorized scope.</p>}</section>}
    {error && <div className="staff-directory-error" role="alert"><strong>Unable to load staff directory.</strong><p>{error}</p><button type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {loading ? <div className="staff-directory-empty" role="status">Loading scoped staff accounts…</div> : !error && items.length === 0 ? <div className="staff-directory-empty">No staff accounts match this search in your authorized scope.</div> : !error && <div className="staff-directory-table-wrap"><table><thead><tr><th>Staff member</th><th>Account</th><th>MFA</th><th>Assigned roles</th><th>Details</th></tr></thead><tbody>
      {items.map(item => <tr key={item.staffId}><td><strong>{item.displayName || "Unnamed staff member"}</strong><small>{item.email || "No email recorded"}</small></td><td><span className={"staff-state " + (item.accountStatus || (item.isActive ? "ACTIVE" : "DISABLED")).toLowerCase()}>{statusLabel[item.accountStatus] || (item.isActive ? "Active" : "Disabled")}</span></td><td><span className={item.mfaEnabled ? "staff-mfa enabled" : "staff-mfa missing"}>{item.mfaEnabled ? "Enabled" : "Not enrolled"}</span></td><td>{item.roles.length ? item.roles.join(", ") : "No active roles"}</td><td><button type="button" className="staff-view-button" onClick={() => void viewStaff(item.staffId)}>View</button></td></tr>)}
    </tbody></table></div>}
    <footer className="staff-directory-footer"><span>{items.length} staff accounts on this page</span><div><button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(value => Math.max(0, value - 25))}>Previous</button><button type="button" disabled={!hasMore || loading} onClick={() => setOffset(value => value + 25)}>Next</button></div></footer>
    <p className="staff-directory-note">This first release is read-only. Account creation, role changes, suspension and recovery remain disabled until their server-side authorization, transactional audit and last-security-administrator safeguards are implemented.</p>
  </section>;
}
