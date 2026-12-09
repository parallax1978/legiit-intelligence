import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  const { idOrSlug } = await context.params;
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  const { data: session } = await db
    .from("research_sessions")
    .select("*")
    .eq(isUuid ? "id" : "share_slug", idOrSlug)
    .maybeSingle();

  if (!session) {
    return NextResponse.json({ error: "Research session not found." }, { status: 404 });
  }

  if (!session.is_public) {
    const user = await getCurrentUserProfile();
    if (!user || user.id !== session.user_id) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
  }

  const { data: turns } = await db
    .from("research_turns")
    .select("*")
    .eq("session_id", session.id)
    .order("turn_index", { ascending: true });

  return NextResponse.json({
    session,
    turns: turns ?? [],
  });
}
