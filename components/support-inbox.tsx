"use client";
import { useEffect, useState } from "react";

type Ticket = { id: string; reply_email: string; topic: string; message: string; created_at: string };
export default function SupportInbox() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setTickets([]);
    async function load() {
      try {
        const headers = {};
        const response = await fetch("/api/admin/support?offset=" + offset, { headers, cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load support requests.");
        if (active) setTickets(result.tickets);
      } catch (error) { if (active) setError(error instanceof Error ? error.message : "Unable to load support requests."); }
      finally { if (active) setLoading(false); }
    }
    void load(); return () => { active = false; };
  }, [offset, refresh]);
  return <section style={{margin:"30px auto",padding:24,maxWidth:1000,color:"inherit",border:"1px solid var(--line,#333)"}}>
    <h2 style={{fontSize:24,fontWeight:600,marginBottom:8}}>Support inbox</h2>
    <p style={{opacity:.75,marginBottom:16}}>Customer requests for PIXENAR STUDIO. Reply directly by email.</p>
    <button type="button" style={{border:"1px solid var(--line,#555)",padding:"8px 14px"}} onClick={() => setRefresh(r => r + 1)}>Refresh</button>
    {loading ? <p role="status">Loading requests…</p> : error ? <p role="alert">{error}</p> : tickets.length === 0 ? <p style={{marginTop:16}}>No requests on this page.</p> : tickets.map(ticket => <article key={ticket.id} style={{borderTop:"1px solid var(--line,#333)",marginTop:20,paddingTop:20,overflowWrap:"anywhere"}}>
      <h3 style={{fontWeight:600,fontSize:17}}>{ticket.topic}</h3>
      <p style={{opacity:.75,fontSize:13,margin:"6px 0"}}>{new Date(ticket.created_at).toLocaleString()} · {ticket.id}</p>
      <p style={{whiteSpace:"pre-wrap",margin:"12px 0"}}>{ticket.message}</p>
      <a style={{textDecoration:"underline"}} href={"mailto:"+encodeURIComponent(ticket.reply_email)+"?subject="+encodeURIComponent("PIXENAR STUDIO support: "+ticket.topic+" ["+ticket.id+"]")}>Reply to {ticket.reply_email}</a>
    </article>)}
    <div style={{display:"flex",gap:12,marginTop:20}}><button type="button" disabled={loading || offset===0} onClick={() => setOffset(n => Math.max(0,n-25))}>← Previous</button><span>Page {offset/25+1}</span><button type="button" disabled={loading || tickets.length<25} onClick={() => setOffset(n => n+25)}>Next →</button></div>
  </section>;
}
