import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ sessions: [] });

  const user = await getCurrentUserProfile();
  let query = db
    .from("research_sessions")
    .select(
      "id, share_slug, title, initial_objective, turn_count, total_verified_sources, latest_summary, created_at, updated_at"
    )
    .order("updated_at", { ascending: false })
    .limit(20);

  if (user) {
    query = query.or(`user_id.eq.${user.id},is_public.eq.true`);
  } else {
    query = query.eq("is_public", true);
  }

  const { data } = await query;
  return NextResponse.json({ sessions: data ?? [] });
}
