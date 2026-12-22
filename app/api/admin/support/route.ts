import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
async function requireAdmin(_request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle();
  return data?.role === "admin" ? createAdminClient() : null;
}
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const admin = await requireAdmin(request);
    if (!admin) return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });
    const offset = Number(new URL(request.url).searchParams.get("offset") || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return NextResponse.json({ error: "Invalid page." }, { status: 400, headers });
    const { data, error } = await admin.from("support_tickets").select("id,reply_email,topic,message,created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 24);
    if (error) return NextResponse.json({ error: "Unable to load support requests." }, { status: 500, headers });
    return NextResponse.json({ tickets: data ?? [] }, { headers });
  } catch { return NextResponse.json({ error: "Unable to load support requests." }, { status: 503, headers }); }
}
