import { NextResponse } from "next/server";
import { deliverSupportMail, mailConfigured } from "@/lib/support-mail";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
async function requireAdmin(_request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle();
  return data?.role === "admin" ? {client:createAdminClient(), userId:user.id} : null;
}
export const dynamic = "force-dynamic";
export const maxDuration = 45;
const headers = { "Cache-Control": "private, no-store" };
const fail = (error:string,status:number) => NextResponse.json({error},{status,headers});
const uuid = (value:unknown):value is string => typeof value==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin(request);
    if (!auth) return fail("Admin access required.",403);
    const admin = auth.client;
    const url = new URL(request.url);
    const ticketId = url.searchParams.get("ticket");
    if (ticketId) {
      if (!uuid(ticketId)) return fail("Invalid request reference.",400);
      const {data,error} = await admin.from("support_tickets")
        .select("id,reply_email,topic,message,created_at,last_reply_at,support_replies(id,message,created_at),support_mail_outbox(id,kind,reply_id,status,last_error,created_at,lease_until)")
        .eq("id",ticketId).order("created_at",{referencedTable:"support_replies",ascending:true}).maybeSingle();
      if (error) return fail("Unable to load conversation.",500);
      if (!data) return fail("Request not found.",404);
      return NextResponse.json({ticket:data,mailConfigured:mailConfigured()},{headers});
    }
    const offset=Number(url.searchParams.get("offset") || 0);
    const filter=url.searchParams.get("filter") || "all";
    if (!Number.isSafeInteger(offset) || offset<0 || offset>1000000 || !["all","unanswered","answered"].includes(filter)) return fail("Invalid page.",400);
    let query=admin.from("support_tickets").select("id,reply_email,topic,message,created_at,last_reply_at",{count:"exact"});
    if (filter==="unanswered") query=query.is("last_reply_at",null);
    if (filter==="answered") query=query.not("last_reply_at","is",null);
    const {data,error,count}=await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+24);
    if (error) return fail("Unable to load support requests.",500);
    return NextResponse.json({tickets:data??[],total:count??0,mailConfigured:mailConfigured()},{headers});
  } catch { return fail("Unable to load support requests.",503); }
}
export async function POST(request: Request) {
  try {
    if (request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return fail("Invalid request.",403);
    const auth=await requireAdmin(request);
    if(!auth) return fail("Admin access required.",403);
    const admin=auth.client;
    const raw=await request.text();
    if(raw.length>24000) return fail("Message is too long.",413);
    let body:Record<string,unknown>;
    try {body=JSON.parse(raw);} catch {return fail("Invalid request.",400);}
    if(!body || typeof body!=="object" || !uuid(body.ticketId)) return fail("Invalid request reference.",400);
    const {data:ticket,error:ticketError}=await admin.from("support_tickets").select("id").eq("id",body.ticketId).maybeSingle();
    if(ticketError) return fail("Could not check request.",503);
    if(!ticket) return fail("Request not found.",404);
    if(body.action==="reply") {
      if(!uuid(body.replyId) || typeof body.message!=="string" || !body.message.trim() || body.message.length>4000) return fail("Enter a reply of up to 4,000 characters.",400);
      const {data:replyId,error}=await admin.rpc("add_support_reply",{p_id:body.replyId,p_ticket_id:ticket.id,p_author_id:auth.userId,p_message:body.message.trim()});
      if(error) return fail(error.message==="SUPPORT_REPLY_RATE_LIMIT"?"Too many replies. Please wait before sending another.":"Could not save reply.",error.message==="SUPPORT_REPLY_RATE_LIMIT"?429:503);
      let mailStatus="queued";
      try {
        const {data:job}=await admin.from("support_mail_outbox").select("id").eq("ticket_id",ticket.id).eq("reply_id",replyId).maybeSingle();
        if(job) mailStatus=await deliverSupportMail(admin,job.id);
      } catch { /* Reply is already visible in the member's inbox. */ }
      return NextResponse.json({id:replyId,mailStatus},{status:201,headers});
    }
    if(body.action==="retry" && uuid(body.mailId)) {
      if(!mailConfigured()) return fail("Gmail is not configured. Connect the support Gmail account first.",409);
      const {data:job,error}=await admin.from("support_mail_outbox").select("id,status").eq("id",body.mailId).eq("ticket_id",ticket.id).maybeSingle();
      if(error || !job) return fail("Email job not found.",404);
      if(!["queued","failed","sending"].includes(job.status)) return fail("This email was accepted or requires manual review in Gmail Sent.",409);
      const status=await deliverSupportMail(admin,job.id);
      return NextResponse.json({mailStatus:status},{headers});
    }
    return fail("Invalid action.",400);
  } catch { return fail("Could not process support action.",503); }
}
