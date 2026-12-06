import { useCallback, useEffect, useState } from "react";
import { adminApi, type AuditEvent } from "../lib/api";
import "./AuditLogPanel.css";

export default function AuditLogPanel() {
  const [items,setItems]=useState<AuditEvent[]>([]);
  const [eventCode,setEventCode]=useState("");
  const [outcome,setOutcome]=useState("");
  const [offset,setOffset]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [reload,setReload]=useState(0);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{const result=await adminApi.listAuditEvents({eventCode,outcome,offset});setItems(result.items);setHasMore(result.hasMore);}
    catch(e){setError(e instanceof Error?e.message:"AUDIT_LOG_UNAVAILABLE");}
    finally{setLoading(false);}
  },[eventCode,outcome,offset,reload]);
  useEffect(()=>{void load();},[load]);
  return <section className="audit-log">
    <header className="audit-log-head"><div><h2>Security & administrative events</h2><p>Read-only audit records for staff accounts within your authorized scope.</p></div><button type="button" disabled={loading} onClick={()=>setReload(v=>v+1)}>Refresh</button></header>
    <div className="audit-log-filters"><input aria-label="Filter event code" maxLength={80} placeholder="Filter event code" value={eventCode} onChange={e=>{setEventCode(e.target.value);setOffset(0);}}/><select aria-label="Filter event outcome" value={outcome} onChange={e=>{setOutcome(e.target.value);setOffset(0);}}><option value="">All outcomes</option><option value="SUCCESS">Success</option><option value="DENIED">Denied</option><option value="FAILURE">Failure</option></select></div>
    {loading?<div className="audit-empty" role="status">Loading audit records…</div>:error?<div className="audit-error" role="alert">Unable to load audit records: {error}</div>:items.length===0?<div className="audit-empty">No audit events found in this authorized scope.</div>:<div className="audit-log-table"><table><thead><tr><th>Time</th><th>Event</th><th>Outcome</th><th>Actor</th><th>Target</th><th>Request ID</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td>{new Date(item.createdAt).toLocaleString()}</td><td><strong>{item.eventCode}</strong></td><td><span className={"audit-outcome "+item.outcome.toLowerCase()}>{item.outcome}</span></td><td>{item.actorDisplayName||"System"}</td><td>{item.targetDisplayName||"—"}</td><td><small>{item.requestId||"—"}</small></td></tr>)}</tbody></table></div>}
    <footer className="audit-foot"><span>{items.length} records on this page</span><div><button type="button" disabled={offset===0||loading} onClick={()=>setOffset(v=>Math.max(0,v-25))}>Previous</button> <button type="button" disabled={!hasMore||loading} onClick={()=>setOffset(v=>v+25)}>Next</button></div></footer>
  </section>;
}
