import { useCallback, useEffect, useState } from "react";
import { adminApi, getApiSession, type AdminStaffDetail, type AdminStaffRecord, type AdminStaffRoleCatalogEntry } from "../lib/api";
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
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<AdminStaffDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [roleCatalog, setRoleCatalog] = useState<AdminStaffRoleCatalogEntry[]>([]);
  const [roleCatalogLoading, setRoleCatalogLoading] = useState(false);
  const [roleCatalogError, setRoleCatalogError] = useState("");
  const canViewRoleCatalog = getApiSession()?.principal.assignments?.some(assignment => assignment.permissions?.includes("staff.roles.manage")) === true;

  const viewStaff = async (staffId: string) => {
    setSelected(null); setDetailError(""); setDetailLoading(true);
    try { setSelected(await adminApi.getStaff(staffId)); }
    catch (cause) { setDetailError(cause instanceof Error ? cause.message : "STAFF_DETAIL_UNAVAILABLE"); }
    finally { setDetailLoading(false); }
  };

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

  useEffect(() => {
    if (!canViewRoleCatalog) return;
    let active = true;
    setRoleCatalogLoading(true);
    setRoleCatalogError("");
    adminApi.listAssignableStaffRoles().then(result => {
      if (active) setRoleCatalog(result);
    }).catch(cause => {
      if (active) setRoleCatalogError(cause instanceof Error ? cause.message : "STAFF_ROLE_CATALOG_UNAVAILABLE");
    }).finally(() => {
      if (active) setRoleCatalogLoading(false);
    });
    return () => { active = false; };
  }, [canViewRoleCatalog]);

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
    {canViewRoleCatalog && <section className="staff-role-catalog" aria-labelledby="staff-role-catalog-title">
      <header><div><span>ACCESS GOVERNANCE</span><h3 id="staff-role-catalog-title">Role catalogue</h3><p>Reference view of roles that fall within your current permission ceiling.</p></div><span className="staff-role-readonly">READ ONLY</span></header>
      {roleCatalogLoading ? <div className="staff-directory-empty" role="status">Loading role definitions…</div>
        : roleCatalogError ? <div className="staff-directory-error" role="alert">Role catalogue unavailable: {roleCatalogError}</div>
        : roleCatalog.length === 0 ? <div className="staff-directory-empty">No roles are currently eligible for display under your permission set.</div>
        : <div className="staff-role-grid">{roleCatalog.map(role => <article className="staff-role-card" key={role.roleCode}><div><strong>{role.name}</strong><code>{role.roleCode}</code></div><p>{role.description || "No description provided."}</p><div className="staff-permission-list" aria-label={`Permissions for ${role.name}`}>{role.permissions.map(permission => <span key={permission}>{permission}</span>)}</div></article>)}</div>}
      <p className="staff-role-footnote">Role assignment and privilege changes are intentionally not available in this view. They will be enabled only after transactional authorization and audit safeguards are complete.</p>
    </section>}
    <footer className="staff-directory-footer"><span>{items.length} staff accounts on this page</span><div><button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(value => Math.max(0, value - 25))}>Previous</button><button type="button" disabled={!hasMore || loading} onClick={() => setOffset(value => value + 25)}>Next</button></div></footer>
    <p className="staff-directory-note">This first release is read-only. Account creation, role changes, suspension and recovery remain disabled until their server-side authorization, transactional audit and last-security-administrator safeguards are implemented.</p>
  </section>;
}
