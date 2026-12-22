import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supportEmail } from "@/lib/support-topics";

export const SUPPORT_BRAND = "PIXENAR STUDIO";
export type MailStatus = "queued" | "sending" | "accepted" | "failed" | "uncertain";
export function mailConfigured() {
  return Boolean(process.env.SUPPORT_GMAIL_CLIENT_ID && process.env.SUPPORT_GMAIL_CLIENT_SECRET && process.env.SUPPORT_GMAIL_REFRESH_TOKEN);
}
const emailPattern = /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
function safeAddress(value: unknown): value is string {
  return typeof value === "string" && value.length <= 320 && emailPattern.test(value);
}
function encodeHeader(value: string) {
  // Fold encoded words to short RFC 2047 lines without splitting characters.
  const words: string[] = [];
  let chunk = "";
  for (const char of value) {
    if (Buffer.byteLength(chunk + char, "utf8") > 36) {
      words.push("=?UTF-8?B?" + Buffer.from(chunk, "utf8").toString("base64") + "?=");
      chunk = "";
    }
    chunk += char;
  }
  if (chunk) words.push("=?UTF-8?B?" + Buffer.from(chunk, "utf8").toString("base64") + "?=");
  return words.join("\r\n ");
}
function rawMail({ to, replyTo, subject, text, id }: {to:string;replyTo:string;subject:string;text:string;id:string}) {
  if (!safeAddress(to) || !safeAddress(replyTo)) throw new Error("Invalid email address");
  const encodedBody = Buffer.from(text.replace(/\r?\n/g,"\r\n"),"utf8").toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
  const mime = [
    "From: " + encodeHeader(SUPPORT_BRAND + " Support") + " <" + supportEmail + ">",
    "To: " + to, "Reply-To: " + replyTo,
    "Subject: " + encodeHeader(subject),
    "Message-ID: <pixenar-support-" + id + "@gmail.com>",
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "", encodedBody,
  ].join("\r\n");
  return Buffer.from(mime,"utf8").toString("base64url");
}
async function getAccessToken() {
  const body = new URLSearchParams({
    client_id: process.env.SUPPORT_GMAIL_CLIENT_ID || "",
    client_secret: process.env.SUPPORT_GMAIL_CLIENT_SECRET || "",
    refresh_token: process.env.SUPPORT_GMAIL_REFRESH_TOKEN || "",
    grant_type: "refresh_token",
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body,
    cache:"no-store", signal:AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error("Gmail authorization failed; reconnect account");
  const { access_token: token } = await response.json();
  if (typeof token !== "string" || !token) throw new Error("Gmail authorization failed; reconnect account");
  // Identity scope ensures that a misconfigured credential cannot silently
  // send from a different Google account. No mailbox read scope is required.
  const identity = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers:{Authorization:"Bearer " + token}, cache:"no-store", signal:AbortSignal.timeout(6500),
  });
  if (!identity.ok) throw new Error("Gmail identity verification failed; reconnect account");
  const profile = await identity.json();
  if (profile.email_verified !== true || typeof profile.email !== "string" || profile.email.toLowerCase() !== supportEmail.toLowerCase()) {
    throw new Error("Gmail sender must be " + supportEmail);
  }
  return token;
}

export async function getMailState(admin: SupabaseClient, id:string): Promise<MailStatus> {
  const {data} = await admin.from("support_mail_outbox").select("status").eq("id",id).maybeSingle();
  return data?.status as MailStatus || "queued";
}

/** Actual dispatch occurs only server-side; a failure never rolls back the ticket or reply. */
export async function deliverSupportMail(admin: SupabaseClient, id:string): Promise<MailStatus> {
  if (!mailConfigured()) return getMailState(admin,id);
  const claim = crypto.randomUUID();
  const {data:claimed,error:claimError} = await admin.rpc("claim_support_mail",{p_id:id,p_token:claim});
  if (claimError || claimed !== true) return getMailState(admin,id);
  let sendStarted = false;
  let status:MailStatus = "failed";
  let providerId:string|null = null;
  let reason:string|null = null;
  try {
    const {data:job,error:jobError} = await admin.from("support_mail_outbox").select("ticket_id,reply_id,kind").eq("id",id).single();
    if (jobError || !job) throw new Error("Mail job unavailable");
    const {data:ticket,error:ticketError} = await admin.from("support_tickets").select("id,topic,reply_email,message").eq("id",job.ticket_id).single();
    if (ticketError || !ticket || !safeAddress(ticket.reply_email)) throw new Error("Ticket email unavailable");
    const reference = "Support reference: " + ticket.id;
    let raw:string;
    if (job.kind === "notification") {
      raw = rawMail({id,to:supportEmail,replyTo:ticket.reply_email,
        subject:"[" + SUPPORT_BRAND + "] New support request: " + ticket.topic,
        text: SUPPORT_BRAND + "\nNew support request\n" + reference + "\nMember: " + ticket.reply_email + "\nTopic: " + ticket.topic + "\n\n" + ticket.message + "\n\nReply from the project's Admin support inbox to keep the conversation in one place."
      });
    } else {
      const {data:reply,error} = await admin.from("support_replies").select("message").eq("id",job.reply_id).eq("ticket_id",ticket.id).single();
      if (error || !reply) throw new Error("Reply unavailable");
      raw = rawMail({id,to:ticket.reply_email,replyTo:supportEmail,
        subject:"[" + SUPPORT_BRAND + "] Reply: " + ticket.topic,
        text: SUPPORT_BRAND + " Support\n" + reference + "\n\n" + reply.message + "\n\nYou can also see this reply in Help & Support → My requests."
      });
    }
    const token = await getAccessToken();
    sendStarted = true;
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method:"POST", headers:{Authorization:"Bearer " + token,"Content-Type":"application/json"},
      body:JSON.stringify({raw}), cache:"no-store", signal:AbortSignal.timeout(9000),
    });
    if (response.ok) {
      const result = await response.json();
      if (typeof result.id === "string" && result.id) {
        status = "accepted"; providerId = result.id;
      } else { status = "uncertain"; reason = "Check Gmail Sent for this reference"; }
    } else if ([400,401,403,404,429].includes(response.status)) {
      status = "failed"; reason = "Gmail rejected request (HTTP " + response.status + ")";
    } else {
      status = "uncertain"; reason = "Check Gmail Sent (HTTP " + response.status + ")";
    }
  } catch {
    status = sendStarted ? "uncertain" : "failed";
    reason = sendStarted ? "Check Gmail Sent for this reference" : "Gmail not authorized, wrong sender, or mail data unavailable";
  }
  const {error} = await admin.from("support_mail_outbox")
    .update({status,provider_id:providerId,last_error:reason,claim_token:null,lease_until:null,accepted_at:status==="accepted"?new Date().toISOString():null})
    .eq("id",id).eq("claim_token",claim);
  return error ? "uncertain" : status;
}
