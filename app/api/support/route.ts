import { NextResponse } from "next/server";
import { deliverSupportMail } from "@/lib/support-mail";
import { allSupportTopics } from "@/lib/support-topics";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
async function getUser(_request: Request) { const supabase = await createClient(); const { data } = await supabase.auth.getUser(); return data.user; }
const adminClient = createAdminClient;

export const dynamic = "force-dynamic";
export const maxDuration = 45;
const noCache = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: noCache });

export async function GET(request: Request) {
  try {
    const user = await getUser(request);
    if (!user?.email) return error("Sign in to contact support.", 401);
    if (new URL(request.url).searchParams.get("requests") === "1") {
      const offset = Number(new URL(request.url).searchParams.get("offset") || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return error("Invalid page.",400);
      const { data, error: dbError } = await adminClient().from("support_tickets")
        .select("id,topic,message,created_at,last_reply_at,support_replies(id,message,created_at)")
        .eq("user_id", user.id).order("created_at", {ascending:false}).order("id",{ascending:false})
        .order("created_at",{referencedTable:"support_replies",ascending:true}).range(offset,offset+24);
      if (dbError) return error("Could not load your requests.",503);
      return NextResponse.json({email:user.email,tickets:data??[]},{headers:noCache});
    }
    return NextResponse.json({ email: user.email }, { headers: noCache });
  } catch { return error("Could not check your account.", 503); }
}
export async function POST(request: Request) {
  try {
    // Cookie-backed Studio requests must be same-origin; iDEA additionally requires a verified bearer token.
    if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return error("Invalid request.", 403);
    const user = await getUser(request);
    if (!user?.email || user.is_anonymous) return error("Sign in to contact support.", 401);
    const raw = await request.text();
    if (raw.length > 24000) return error("Message is too long.", 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return error("Invalid request.", 400); }
    if (!body || typeof body !== "object") return error("Invalid request.", 400);
    const { topic, message, requestId } = body as Record<string, unknown>;
    if (typeof topic !== "string" || !allSupportTopics.some(value => value === topic) ||
        typeof message !== "string" || message.trim().length < 1 || message.length > 4000 ||
        typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return error("Select a topic and enter a message of up to 4,000 characters.", 400);
    }
    const admin = adminClient();
    const { data, error: dbError } = await admin.rpc("submit_support_ticket", {
      p_id: requestId, p_user_id: user.id, p_email: user.email, p_topic: topic, p_message: message.trim()
    });
    if (dbError) {
      if (dbError.message === "SUPPORT_RATE_LIMIT") return error("You have sent several requests. Please wait an hour before sending another.", 429);
      return error("Your request could not be saved. Please try again or email support.", 503);
    }
    // The notification job is created by the same transaction as the ticket.
    // An email failure must NOT turn a saved request into a client error.
    let notification = "queued";
    try {
      const {data:job} = await admin.from("support_mail_outbox").select("id")
        .eq("ticket_id",data).eq("kind","notification").maybeSingle();
      if (job) notification = await deliverSupportMail(admin,job.id);
    } catch { /* The job remains in the admin inbox for retry. */ }
    return NextResponse.json({ id: data, notification }, { status: 201, headers: noCache });
  } catch { return error("Could not submit your request. Please try again or email support.", 503); }
}
