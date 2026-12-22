"use client";
import { useEffect, useRef, useState } from "react";

import styles from "./support-inbox.module.css";

type Ticket={id:string;reply_email:string;topic:string;message:string;created_at:string;last_reply_at:string|null};
type Reply={id:string;message:string;created_at:string};
type Delivery={id:string;kind:"notification"|"reply";reply_id:string|null;status:string;last_error:string|null;lease_until:string|null};
type Thread=Ticket&{support_replies:Reply[];support_mail_outbox:Delivery[]};
const time=(s:string)=>new Date(s).toLocaleString();
const statusLabel:Record<string,string>={queued:"Queued",sending:"Sending",accepted:"Accepted by Gmail",failed:"Failed",uncertain:"Check Gmail Sent"};
async function authHeaders():Promise<Record<string,string>> { return {}; }
async function api(path:string,body?:Record<string,unknown>) {
  const headers=await authHeaders();
  const response=await fetch("/api/admin/support"+path,{cache:"no-store",headers:{...headers,...(body?{"Content-Type":"application/json"}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Unable to process request.");
  return result;
}
export default function SupportInbox() {
  const [tickets,setTickets]=useState<Ticket[]>([]);
  const [offset,setOffset]=useState(0);
  const [total,setTotal]=useState(0);
  const [filter,setFilter]=useState("all");
  const [selected,setSelected]=useState<string|null>(null);
  const [thread,setThread]=useState<Thread|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadingThread,setLoadingThread]=useState(false);
  const [error,setError]=useState("");
  const [threadError,setThreadError]=useState("");
  const [feedback,setFeedback]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [configured,setConfigured]=useState<boolean|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const requestId=useRef<string|null>(null);
  const pending=useRef(false);

  useEffect(()=>{
    let active=true;
    setLoading(true);setError("");
    api("?offset="+offset+"&filter="+filter).then(result=>{
      if(!active)return;
      setTickets(result.tickets);setTotal(result.total);setConfigured(result.mailConfigured);
    }).catch(error=>{if(active)setError(error.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[offset,filter,refresh]);
  useEffect(()=>{
    let active=true;
    if(!selected){setThread(null);return;}
    setLoadingThread(true);setThreadError("");
    api("?ticket="+encodeURIComponent(selected)).then(result=>{if(active){setThread(result.ticket);setConfigured(result.mailConfigured);}})
      .catch(error=>{if(active)setThreadError(error.message);}).finally(()=>{if(active)setLoadingThread(false);});
    return()=>{active=false;};
  },[selected,refresh]);
  function select(id:string){
    if(pending.current||selected===id)return;
    setSelected(id);setThread(null);setMessage("");setFeedback("");setThreadError("");requestId.current=null;
  }
  async function action(payload:Record<string,unknown>,reply=false) {
    if(!selected||pending.current)return;
    pending.current=true;setBusy(true);setFeedback("");setThreadError("");
    try {
      const result=await api("",{...payload,ticketId:selected});
      if(reply){setMessage("");requestId.current=null;}
      setFeedback((reply?"Reply saved in the member's inbox. ":"")+"Email: "+(statusLabel[result.mailStatus]||result.mailStatus)+".");
      setRefresh(n=>n+1);
    }catch(error){setThreadError(error instanceof Error?error.message:"Could not complete action.");}
    finally{pending.current=false;setBusy(false);}
  }
  function delivery(job:Delivery|undefined) {
    if(!job)return <span className={styles.muted}>No email scheduled (older request)</span>;
    const retryable=job.status==="queued"||job.status==="failed"||(job.status==="sending"&&!!job.lease_until&&new Date(job.lease_until).getTime()<Date.now());
    return <div className={styles.delivery}><span className={styles.status} data-status={job.status}>{statusLabel[job.status]||job.status}</span>
      {retryable&&<button type="button" disabled={busy||!configured} onClick={()=>void action({action:"retry",mailId:job.id})}>Retry email</button>}
      {job.last_error&&<small>{job.last_error}</small>}
    </div>;
  }
  return <section className={styles.inbox} aria-label="Support inbox">
    <div className={styles.heading}><div><h2>Support inbox</h2><p>PIXENAR STUDIO · Customer messages and replies</p></div><button type="button" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>↻ Refresh</button></div>
    {configured===false&&<p className={styles.notice} role="status">Gmail is not connected. Requests and replies are saved in the website; outgoing emails remain queued until Gmail is authorized.</p>}
    {configured===true&&<p className={styles.muted}>Gmail sender: tech.knoxznyx36@gmail.com · Email status shows when Gmail accepts a message.</p>}
    <nav className={styles.tabs} aria-label="Filter support requests">{[["all","All messages"],["unanswered","Awaiting reply"],["answered","Replied"]].map(([value,label])=><button key={value} type="button" disabled={busy} aria-pressed={filter===value} onClick={()=>{setFilter(value);setOffset(0);}}>{label}</button>)}</nav>
    <div className={styles.layout}>
      <div className={styles.list}>
        {loading?<p role="status">Loading messages…</p>:error?<p role="alert">{error}</p>:tickets.length===0?<p>No messages in this view.</p>:tickets.map(ticket=><button className={styles.ticket} key={ticket.id} disabled={busy} aria-pressed={selected===ticket.id} type="button" onClick={()=>select(ticket.id)}>
          <span className={styles.ticketTitle}>{ticket.topic}</span><span className={styles.email}>{ticket.reply_email}</span>
          <span className={styles.preview}>{ticket.message}</span><span className={styles.meta}>{time(ticket.created_at)} · {ticket.last_reply_at?"Replied":"Awaiting reply"}</span>
        </button>)}
        <div className={styles.paging}><button type="button" disabled={busy||loading||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-25))}>←</button><span>{total?offset+1:0}–{Math.min(total,offset+25)} / {total}</span><button type="button" disabled={busy||loading||offset+25>=total} onClick={()=>setOffset(n=>n+25)}>→</button></div>
      </div>
      <div className={styles.conversation}>
        {!selected?<p className={styles.muted}>Select a message to read and reply.</p>:loadingThread&&!thread?<p role="status">Loading conversation…</p>:null}
        {threadError&&<p role="alert" className={styles.notice}>{threadError}</p>}
        {thread&&thread.id===selected&&<>
          <header><h3>{thread.topic}</h3><p className={styles.email}>{thread.reply_email}</p><span className={styles.meta}>Ref. {thread.id}</span></header>
          <article className={styles.message}><div className={styles.messageHead}><strong>Member</strong><time>{time(thread.created_at)}</time></div><p>{thread.message}</p>{delivery(thread.support_mail_outbox.find(job=>job.kind==="notification"))}</article>
          {thread.support_replies.map(reply=><article className={styles.reply} key={reply.id}><div className={styles.messageHead}><strong>Support reply</strong><time>{time(reply.created_at)}</time></div><p>{reply.message}</p>{delivery(thread.support_mail_outbox.find(job=>job.reply_id===reply.id))}</article>)}
          <form className={styles.compose} onSubmit={event=>{event.preventDefault();if(!message.trim())return;requestId.current??=crypto.randomUUID();void action({action:"reply",replyId:requestId.current,message:message.trim()},true)}}>
            <label htmlFor="support-reply">Reply to {thread.reply_email}</label>
            <textarea id="support-reply" value={message} maxLength={4000} disabled={busy} required onChange={event=>{setMessage(event.target.value);requestId.current=null;}} placeholder="Write your reply to the member…" />
            <div className={styles.composeFooter}><span className={styles.muted}>{message.length}/4000</span><button className={styles.primary} type="submit" disabled={busy||!message.trim()}>{busy?"Processing…":"Send reply"}</button></div>
            {feedback&&<p role="status" className={styles.notice}>{feedback}</p>}
          </form>
        </>}
      </div>
    </div>
  </section>
}
