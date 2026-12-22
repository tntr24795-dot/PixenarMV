"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { supportTopics, allSupportTopics, supportEmail } from "@/lib/support-topics";
import styles from "./support-panel.module.css";


async function authHeaders(): Promise<Record<string, string>> {
  return {};
}

function SupportPanel({ onClose }: { onClose?: () => void }) {
  const [tab, setTab] = useState<"faq" | "contact" | "requests">("faq");
  const section = useRef<HTMLElement>(null);
  const [topic, setTopic] = useState<string>(allSupportTopics[0]);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [sent, setSent] = useState(false);
  const requestId = useRef<string | null>(null);
  type RequestItem = { id:string;topic:string;message:string;created_at:string;last_reply_at:string|null;support_replies:{id:string;message:string;created_at:string}[] };
  const [requests,setRequests]=useState<RequestItem[]>([]);
  const [requestsLoading,setRequestsLoading]=useState(false);
  const [requestsError,setRequestsError]=useState("");
  const [requestOffset,setRequestOffset]=useState(0);
  const [requestRefresh,setRequestRefresh]=useState(0);
  useEffect(()=>{
    if(tab!=="requests"||!email)return;
    let active=true;
    setRequestsLoading(true);setRequestsError("");setRequests([]);
    authHeaders().then(headers=>fetch("/api/support?requests=1&offset="+requestOffset,{headers,cache:"no-store"})).then(async response=>{
      const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load requests.");
      if(active)setRequests(result.tickets);
    }).catch(error=>{if(active)setRequestsError(error.message);}).finally(()=>{if(active)setRequestsLoading(false);});
    return()=>{active=false;};
  },[tab,email,requestOffset,requestRefresh]);

  useEffect(() => {
    let active = true;
    authHeaders().then(headers => fetch("/api/support", { headers, cache: "no-store" }))
      .then(async response => response.ok ? response.json() : null)
      .then(data => { if (active && typeof data?.email === "string") setEmail(data.email); })
      .catch(() => {})
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !message.trim() || !email) return;
    setSending(true);
    setFeedback("");
    try {
      requestId.current ??= crypto.randomUUID();
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { ...(await authHeaders()), "Content-Type": "application/json" },
        body: JSON.stringify({ topic, message: message.trim(), requestId: requestId.current }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not submit your request. Please try again.");
      setSent(true);
      setFeedback("Your request has been received. Reference: " + result.id + ". You can track the reply in My requests.");
      setMessage("");
      requestId.current = null;
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not submit your request. Please try again.");
    } finally { setSending(false); }
  }

  function switchTab(next: "faq" | "contact" | "requests") { setTab(next); section.current?.scrollIntoView({ block: "start" }); }
  return <section ref={section} className={styles.panel}>
    <header className={styles.header}>
      {onClose && <button type="button" className={styles.close} aria-label="Close help and support" onClick={onClose}>×</button>}
      <span className={styles.eyebrow}>Support</span>
      <h2 id="pixenar-help-title">Help &amp; support</h2>
      <p>Find the fix for the most common problems, or send us a message and we will look at your account.</p>
    </header>
    <div className={styles.body}>
      <div className={styles.tabs} aria-label="Support options" style={{gridTemplateColumns:email?"repeat(3,minmax(0,1fr))":undefined}}>
        <button type="button" className={styles.tab} aria-pressed={tab === "faq"} onClick={() => switchTab("faq")}>▤ &nbsp; Fix it yourself</button>
        <button type="button" className={styles.tab} aria-pressed={tab === "contact"} onClick={() => switchTab("contact")}>▱ &nbsp; Contact us</button>
        {email && <button type="button" className={styles.tab} aria-pressed={tab==="requests"} onClick={()=>switchTab("requests")}>My requests</button>}
      </div>
      {tab === "faq" ? <>
        {supportTopics.map(([title, subtitle, steps], index) => <details className={styles.faq} key={title} open={index === 0}>
          <summary><strong>{title}</strong><small>{subtitle}</small></summary>
          <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
        </details>)}
        <div className={styles.callout}><p>Not covered here? Send us the details and we will look at your account.</p><button type="button" className={styles.contactButton} onClick={() => switchTab("contact")}>Contact us</button></div>
      </> : tab==="requests" ? <div className={styles.requests}>
        <div className={styles.requestsHeading}><h3>My support requests</h3><button type="button" className={styles.contactButton} disabled={requestsLoading} onClick={()=>setRequestRefresh(n=>n+1)}>Refresh</button></div>
        {requestsLoading?<p role="status">Loading requests…</p>:requestsError?<p role="alert">{requestsError}</p>:requests.length===0?<p>No requests yet.</p>:requests.map(item=><details className={styles.faq} key={item.id}>
          <summary><strong>{item.topic}</strong><small>{new Date(item.created_at).toLocaleString()} · {item.last_reply_at?"Replied":"Awaiting reply"}</small></summary>
          <div className={styles.threadMessage}><strong>Your message</strong><p>{item.message}</p><small>Reference: {item.id}</small></div>
          {item.support_replies.map(reply=><div className={styles.threadMessage} key={reply.id}><strong>Pixenar support</strong><small>{new Date(reply.created_at).toLocaleString()}</small><p>{reply.message}</p></div>)}
        </details>)}
        <div className={styles.requestsHeading}><button type="button" disabled={requestsLoading||requestOffset===0} className={styles.tab} onClick={()=>setRequestOffset(n=>Math.max(0,n-25))}>Previous</button><button type="button" disabled={requestsLoading||requests.length<25} className={styles.tab} onClick={()=>setRequestOffset(n=>n+25)}>Next</button></div>
      </div> : <form className={styles.form} onSubmit={send}>
        <label><span className={styles.fieldLabel}>Topic</span><select value={topic} onChange={event => { setTopic(event.target.value); requestId.current = null; }} disabled={sending}>{allSupportTopics.map(value => <option key={value}>{value}</option>)}</select></label>
        <label><span className={styles.fieldLabel}>What happened?</span><textarea value={message} onChange={event => { setMessage(event.target.value); setSent(false); setFeedback(""); requestId.current = null; }} maxLength={4000} required disabled={sending} placeholder="Tell us what you were trying to do, what you expected and what happened instead."/><p className={styles.counter}>{message.length}/4000</p></label>
        <p className={styles.privacy}>Do not include passwords, verification codes, or payment card details.</p>
        <div className={styles.reply}><span className={styles.fieldLabel}>Reply to</span>{checking ? "Checking your account…" : email || "Sign in to submit a request, or email us below."}</div>
        <button type="submit" className={styles.send} disabled={sending || checking || !email || !message.trim()}>{sending ? "Sending…" : "➤  Send message"}</button>
        {feedback && <p className={styles.feedback} role={sent ? "status" : "alert"}>{feedback}</p>}
        <a className={styles.email} href={"mailto:" + supportEmail + "?subject=" + encodeURIComponent("PIXENAR STUDIO support: " + topic)}>✉ &nbsp; {supportEmail}</a>
      </form>}
    </div>
  </section>;
}

export default function HelpButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!opened) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { document.body.style.overflow = previous; };
  }, [opened]);
  return <>
    <button type="button" className={styles.trigger} title="Help & support" aria-label="Help & support" aria-haspopup="dialog" onClick={() => { setOpened(true); dialog.current?.showModal(); }}>?</button>
    {mounted && createPortal(<dialog ref={dialog} onClose={() => setOpened(false)} className={styles.dialog} aria-labelledby="pixenar-help-title" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      {opened && <SupportPanel onClose={() => dialog.current?.close()} />}
    </dialog>, document.body)}
  </>;
}
export function PublicSupport() {
  return <main className={styles.page}><Link href="/studio" className={styles.pageNav}>← PIXENAR STUDIO</Link><SupportPanel /></main>;
}
export function PricingButton() { return <Link href="/pricing" title="Pricing" aria-label="Pricing" className={styles.pricing}>♢</Link>; }
