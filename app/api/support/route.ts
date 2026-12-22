import { NextResponse } from "next/server";
import { allSupportTopics } from "@/lib/support-topics";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
async function getUser(_request: Request) { const supabase = await createClient(); const { data } = await supabase.auth.getUser(); return data.user; }
const adminClient = createAdminClient;

export const dynamic = "force-dynamic";
const noCache = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: noCache });

export async function GET(request: Request) {
  try {
    const user = await getUser(request);
    if (!user?.email) return error("Sign in to contact support.", 401);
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
    const { data, error: dbError } = await adminClient().rpc("submit_support_ticket", {
      p_id: requestId, p_user_id: user.id, p_email: user.email, p_topic: topic, p_message: message.trim()
    });
    if (dbError) {
      if (dbError.message === "SUPPORT_RATE_LIMIT") return error("You have sent several requests. Please wait an hour before sending another.", 429);
      return error("Your request could not be saved. Please try again or email support.", 503);
    }
    return NextResponse.json({ id: data }, { status: 201, headers: noCache });
  } catch { return error("Could not submit your request. Please try again or email support.", 503); }
}
