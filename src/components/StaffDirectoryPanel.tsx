import { useCallback, useEffect, useState, type FormEvent } from "react";
import { adminApi, getApiSession, type AdminStaffDetail, type AdminStaffRecord, type AdminStaffRoleCatalogEntry, type ProvisionedStaffAccount } from "../lib/api";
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
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [selectedRoleCode, setSelectedRoleCode] = useState("");
  const [selectedScopeKey, setSelectedScopeKey] = useState("");
  const [roleActionBusy, setRoleActionBusy] = useState(false);
  const [roleActionError, setRoleActionError] = useState("");
  const [roleActionSuccess, setRoleActionSuccess] = useState("");
  const [showProvisionForm, setShowProvisionForm] = useState(false);
  const [provisionName, setProvisionName] = useState("");
  const [provisionEmail, setProvisionEmail] = useState("");
  const [provisionLogin, setProvisionLogin] = useState("");
  const [provisionRoleCode, setProvisionRoleCode] = useState("");
  const [provisionScopeKey, setProvisionScopeKey] = useState("");
  const [provisionBusy, setProvisionBusy] = useState(false);
  const [provisionError, setProvisionError] = useState("");
  const [provisionedAccount, setProvisionedAccount] = useState<ProvisionedStaffAccount | null>(null);
  const [credentialCopied, setCredentialCopied] = useState(false);
  const [credentialCopyError, setCredentialCopyError] = useState("");

  const managementScopes = (getApiSession()?.principal.assignments ?? [])
    .filter(assignment => assignment.permissions?.includes("staff.roles.manage"))
    .map(assignment => ({
      collegeId: assignment.collegeId ?? null,
      departmentId: assignment.departmentId ?? null,
      key: `${assignment.collegeId ?? "*"}|${assignment.departmentId ?? "*"}`
    }))
    .filter((scope, index, all) => all.findIndex(item => item.key === scope.key) === index);
  const canViewRoleCatalog = managementScopes.length > 0;
  const accountCreationScopes = (getApiSession()?.principal.assignments ?? [])
    .filter(assignment =>
      assignment.permissions?.includes("staff.manage") &&
      assignment.permissions?.includes("staff.roles.manage")
    )
    .map(assignment => ({
      collegeId: assignment.collegeId ?? null,
      departmentId: assignment.departmentId ?? null,
      key: `${assignment.collegeId ?? "*"}|${assignment.departmentId ?? "*"}`
    }))
    .filter((scope, index, all) => all.findIndex(item => item.key === scope.key) === index);
  const canProvisionStaff = accountCreationScopes.length > 0 && canViewRoleCatalog;

  const scopeLabel = (scope: { collegeId: string | null; departmentId: string | null }) =>
    scope.departmentId ? `Department · ${scope.departmentId.slice(0, 8)}`
      : scope.collegeId ? `College · ${scope.collegeId.slice(0, 8)}` : "University-wide";

  const refreshSelectedStaff = async (staffId: string) => {
    const [detail] = await Promise.all([adminApi.getStaff(staffId)]);
    setSelected(detail);
    setReload(value => value + 1);
  };

  const provisionStaffAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const scope = accountCreationScopes.find(item => item.key === provisionScopeKey) ?? accountCreationScopes[0];
    if (!scope || !provisionRoleCode) return;
    setProvisionBusy(true);
    setProvisionError("");
    setProvisionedAccount(null);
    setCredentialCopied(false);
    setCredentialCopyError("");
    try {
      const result = await adminApi.createStaffAccount({
        displayName: provisionName,
        email: provisionEmail.trim() || null,
        loginIdentifier: provisionLogin,
        roleCode: provisionRoleCode,
        collegeId: scope.collegeId,
        departmentId: scope.departmentId
      });
      setProvisionedAccount(result);
      setShowProvisionForm(false);
      setProvisionName("");
      setProvisionEmail("");
      setProvisionLogin("");
      setReload(value => value + 1);
    } catch (cause) {
      setProvisionError(cause instanceof Error ? cause.message : "STAFF_ACCOUNT_PROVISIONING_FAILED");
    } finally {
      setProvisionBusy(false);
    }
  };

  const assignSelectedRole = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !selectedRoleCode) return;
    const scope = managementScopes.find(item => item.key === selectedScopeKey) ?? managementScopes[0];
    if (!scope) return;
    setRoleActionBusy(true);
    setRoleActionError("");
    setRoleActionSuccess("");
    try {
      await adminApi.assignStaffRole(selected.staffId, {
        roleCode: selectedRoleCode,
        collegeId: scope.collegeId,
        departmentId: scope.departmentId
      });
      await refreshSelectedStaff(selected.staffId);
      setShowRoleForm(false);
      setRoleActionSuccess("Role assignment saved and recorded in the security audit log.");
    } catch (cause) {
      setRoleActionError(cause instanceof Error ? cause.message : "STAFF_ROLE_ASSIGNMENT_FAILED");
    } finally {
      setRoleActionBusy(false);
    }
  };

  const revokeSelectedRole = async (assignmentId: string, roleCode: string) => {
    if (!selected || !window.confirm(`Revoke ${roleCode} from this staff account? This takes effect on the next authenticated request.`)) return;
    setRoleActionBusy(true);
    setRoleActionError("");
    setRoleActionSuccess("");
    try {
      await adminApi.revokeStaffRole(selected.staffId, assignmentId);
      await refreshSelectedStaff(selected.staffId);
      setRoleActionSuccess("Role assignment revoked and recorded in the security audit log.");
    } catch (cause) {
      setRoleActionError(cause instanceof Error ? cause.message : "STAFF_ROLE_REVOCATION_FAILED");
    } finally {
      setRoleActionBusy(false);
    }
  };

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
      <div className="staff-directory-actions">
        {canProvisionStaff && <button type="button" onClick={() => {
          setShowProvisionForm(value => !value);
          setProvisionError("");
          setProvisionRoleCode(roleCatalog[0]?.roleCode ?? "");
          setProvisionScopeKey(accountCreationScopes[0]?.key ?? "");
        }} disabled={roleCatalogLoading || roleCatalog.length === 0}>{showProvisionForm ? "Close form" : "Create staff account"}</button>}
        <button type="button" className="staff-refresh-button" onClick={() => setReload(value => value + 1)} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
      </div>
    </header>
    {provisionError && <div className="staff-directory-error" role="alert">{provisionError}</div>}
    {showProvisionForm && canProvisionStaff && <form className="staff-provision-form" onSubmit={provisionStaffAccount}>
      <header><div><span>SECURE ACCOUNT PROVISIONING</span><h3>Create staff identity</h3><p>The account receives one scoped role. The server stores only an Argon2id password hash.</p></div></header>
      <div className="staff-provision-grid">
        <label>Official full name<input value={provisionName} onChange={event => setProvisionName(event.target.value)} maxLength={160} required autoComplete="name"/></label>
        <label>Official email <span>(optional)</span><input type="email" value={provisionEmail} onChange={event => setProvisionEmail(event.target.value)} maxLength={254} autoComplete="email"/></label>
        <label>Approved login identifier<input value={provisionLogin} onChange={event => setProvisionLogin(event.target.value)} maxLength={128} required autoComplete="off"/></label>
        <label>Initial role<select value={provisionRoleCode} onChange={event => setProvisionRoleCode(event.target.value)} required><option value="">Choose an eligible role</option>{roleCatalog.map(role => <option key={role.roleCode} value={role.roleCode}>{role.name} · {role.roleCode}</option>)}</select></label>
        <label>Authority scope<select value={provisionScopeKey} onChange={event => setProvisionScopeKey(event.target.value)} required>{accountCreationScopes.map(scope => <option key={scope.key} value={scope.key}>{scopeLabel(scope)}</option>)}</select></label>
      </div>
      <p className="staff-provision-warning">The generated temporary password is displayed once after creation. Deliver it through a separately verified secure channel. The new staff member must change it and enroll TOTP MFA before accessing operational functions.</p>
      <div className="staff-provision-actions"><button type="submit" disabled={provisionBusy || !provisionName.trim() || !provisionLogin.trim() || !provisionRoleCode || !provisionScopeKey}>{provisionBusy ? "Creating account…" : "Create account and issue temporary credential"}</button></div>
    </form>}
    {provisionedAccount && <section className="staff-provision-result" role="status">
      <header><div><span>ONE-TIME CREDENTIAL</span><h3>Staff account created</h3><p>Save this temporary password now. It cannot be retrieved again from the server.</p></div><button type="button" className="staff-refresh-button" onClick={() => setProvisionedAccount(null)}>Hide credential</button></header>
      <dl><div><dt>Login identifier</dt><dd>{provisionedAccount.loginIdentifier}</dd></div><div><dt>Assigned role</dt><dd>{provisionedAccount.roleCode}</dd></div><div><dt>Staff account ID</dt><dd>{provisionedAccount.staffId}</dd></div></dl>
      <label>Temporary password<input readOnly value={provisionedAccount.temporaryPassword} onFocus={event => event.currentTarget.select()} aria-label="One-time temporary password"/></label>
      <div className="staff-provision-actions"><button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(provisionedAccount.temporaryPassword); setCredentialCopied(true); setCredentialCopyError(""); }
        catch { setCredentialCopyError("Clipboard access is unavailable. Select and copy the password manually."); }
      }}>{credentialCopied ? "Copied" : "Copy temporary password"}</button></div>
      {credentialCopyError && <p role="alert">{credentialCopyError}</p>}
      <p className="staff-provision-warning">Password change required · TOTP MFA enrollment required · No credential is sent by email or stored in the audit log.</p>
    </section>}
    <div className="staff-directory-filters">
      <input aria-label="Search staff" value={search} onChange={event => { setSearch(event.target.value); setOffset(0); }} placeholder="Search by name or email" maxLength={120}/>
      <select aria-label="Filter by account status" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
        <option value="">All account statuses</option><option value="ACTIVE">Active</option><option value="INVITED">Invited</option><option value="LOCKED">Locked</option><option value="DISABLED">Disabled</option>
      </select>
    </div>
    {detailLoading && <div className="staff-directory-empty" role="status">Loading staff account details…</div>}
    {detailError && <div className="staff-directory-error" role="alert">Unable to load account details: {detailError}</div>}
    {selected && <section className="staff-detail-card">
      <header><div><strong>{selected.displayName || "Unnamed staff member"}</strong><small>{selected.email || "No email recorded"} · {selected.staffId}</small></div><button type="button" onClick={() => setSelected(null)}>Close details</button></header>
      <div className="staff-detail-meta"><span>Account: <b>{selected.accountStatus === "ACTIVE" && !selected.mfaEnabled ? "Setup required" : statusLabel[selected.accountStatus]}</b></span><span>MFA: <b>{selected.mfaEnabled ? "Enabled" : "Not enrolled"}</b></span><span>Staff record: <b>{selected.isActive ? "Active" : "Inactive"}</b></span></div>
      <div className="staff-detail-roles-head"><h3>Active role assignments</h3>{canViewRoleCatalog && <button type="button" disabled={roleActionBusy || roleCatalogLoading || roleCatalog.length === 0} onClick={() => { setShowRoleForm(value => !value); setRoleActionError(""); setRoleActionSuccess(""); setSelectedRoleCode(roleCatalog[0]?.roleCode ?? ""); setSelectedScopeKey(managementScopes[0]?.key ?? ""); }}>{showRoleForm ? "Close form" : "Assign role"}</button>}</div>
      {roleActionError && <div className="staff-directory-error" role="alert">{roleActionError}</div>}
      {roleActionSuccess && <div className="staff-role-success" role="status">{roleActionSuccess}</div>}
      {showRoleForm && canViewRoleCatalog && <form className="staff-role-form" onSubmit={assignSelectedRole}>
        <label>Role definition<select value={selectedRoleCode} onChange={event => setSelectedRoleCode(event.target.value)} required><option value="">Choose a role</option>{roleCatalog.map(role => <option key={role.roleCode} value={role.roleCode}>{role.name} · {role.roleCode}</option>)}</select></label>
        <label>Assignment scope<select value={selectedScopeKey} onChange={event => setSelectedScopeKey(event.target.value)} required>{managementScopes.map(scope => <option key={scope.key} value={scope.key}>{scopeLabel(scope)}</option>)}</select></label>
        <p>The selected role is granted only at the chosen scope. Higher-risk security and staff-administration permissions are excluded from this workflow.</p>
        <button type="submit" disabled={roleActionBusy || !selectedRoleCode || !selectedScopeKey}>{roleActionBusy ? "Saving…" : "Confirm assignment"}</button>
      </form>}
      {selected.assignments.length ? selected.assignments.map((assignment,index) => {
        const protectedRole = assignment.permissions.some(permission => ["security.admin", "staff.manage", "staff.roles.manage"].includes(permission));
        return <article className="staff-assignment-row" key={assignment.assignmentId || assignment.roleCode+index}>
          <div><strong>{assignment.roleCode}</strong><small>{scopeLabel(assignment)}</small><p>{assignment.permissions.join(", ") || "No permissions listed"}</p></div>
          {canViewRoleCatalog && !protectedRole && <button type="button" className="staff-revoke-button" disabled={roleActionBusy || !assignment.assignmentId} onClick={() => void revokeSelectedRole(assignment.assignmentId, assignment.roleCode)}>Revoke</button>}
          {protectedRole && <span className="staff-role-protected">Protected role</span>}
        </article>;
      }) : <p>No role assignments in your authorized scope.</p>}
    </section>}
    {error && <div className="staff-directory-error" role="alert"><strong>Unable to load staff directory.</strong><p>{error}</p><button type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {loading ? <div className="staff-directory-empty" role="status">Loading scoped staff accounts…</div> : !error && items.length === 0 ? <div className="staff-directory-empty">No staff accounts match this search in your authorized scope.</div> : !error && <div className="staff-directory-table-wrap"><table><thead><tr><th>Staff member</th><th>Account</th><th>MFA</th><th>Assigned roles</th><th>Details</th></tr></thead><tbody>
      {items.map(item => <tr key={item.staffId}><td><strong>{item.displayName || "Unnamed staff member"}</strong><small>{item.email || "No email recorded"}</small></td><td><span className={"staff-state " + (item.accountStatus === "ACTIVE" && !item.mfaEnabled ? "setup_required" : (item.accountStatus || (item.isActive ? "ACTIVE" : "DISABLED")).toLowerCase())}>{item.accountStatus === "ACTIVE" && !item.mfaEnabled ? "Setup required" : (statusLabel[item.accountStatus] || (item.isActive ? "Active" : "Disabled"))}</span></td><td><span className={item.mfaEnabled ? "staff-mfa enabled" : "staff-mfa missing"}>{item.mfaEnabled ? "Enabled" : "Not enrolled"}</span></td><td>{item.roles.length ? item.roles.join(", ") : "No active roles"}</td><td><button type="button" className="staff-view-button" onClick={() => void viewStaff(item.staffId)}>View</button></td></tr>)}
    </tbody></table></div>}
    {canViewRoleCatalog && <section className="staff-role-catalog" aria-labelledby="staff-role-catalog-title">
      <header><div><span>ACCESS GOVERNANCE</span><h3 id="staff-role-catalog-title">Role catalogue</h3><p>Reference view of roles that fall within your current permission ceiling.</p></div><span className="staff-role-readonly">CONTROLLED ACCESS</span></header>
      {roleCatalogLoading ? <div className="staff-directory-empty" role="status">Loading role definitions…</div>
        : roleCatalogError ? <div className="staff-directory-error" role="alert">Role catalogue unavailable: {roleCatalogError}</div>
        : roleCatalog.length === 0 ? <div className="staff-directory-empty">No roles are currently eligible for display under your permission set.</div>
        : <div className="staff-role-grid">{roleCatalog.map(role => <article className="staff-role-card" key={role.roleCode}><div><strong>{role.name}</strong><code>{role.roleCode}</code></div><p>{role.description || "No description provided."}</p><div className="staff-permission-list" aria-label={`Permissions for ${role.name}`}>{role.permissions.map(permission => <span key={permission}>{permission}</span>)}</div></article>)}</div>}
      <p className="staff-role-footnote">Roles are shown only when their permissions fit an authorized management scope. Assignment and revocation are separately checked by the server and recorded in the security audit log.</p>
    </section>}
    <footer className="staff-directory-footer"><span>{items.length} staff accounts on this page</span><div><button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(value => Math.max(0, value - 25))}>Previous</button><button type="button" disabled={!hasMore || loading} onClick={() => setOffset(value => value + 25)}>Next</button></div></footer>
    <p className="staff-directory-note">New staff accounts remain setup-restricted until the temporary password is changed and mandatory TOTP MFA is enrolled. Account provisioning and role assignment are authorized at the same scope; protected security roles cannot be granted through this workflow.</p>
  </section>;
}
