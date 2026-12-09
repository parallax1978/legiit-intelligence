import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { loadResearchHistory } from "@/lib/intelligence/research-history";
import {
  getResearchViewer,
  PRIVATE_RESEARCH_HEADERS,
  researchOwnerFilter,
} from "@/lib/intelligence/session-access";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  const { idOrSlug } = await context.params;
  const db = createServiceRoleClient();
  const { viewer } = await getResearchViewer();
  const ownerFilter = researchOwnerFilter(viewer);
  const headers = PRIVATE_RESEARCH_HEADERS;
  const unavailable = () => NextResponse.json(
    { error: "Research history is temporarily unavailable." }, { status: 503, headers }
  );
  const notFound = () => NextResponse.json(
    { error: "Research session not found." }, { status: 404, headers }
  );
  if (!db) return unavailable();
  if (!ownerFilter) return notFound();

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  const { data: session, error: sessionError } = await db
    .from("research_sessions")
    .select(
      "id, user_id, share_slug, title, initial_objective, business_context, is_public, turn_count, total_verified_sources, latest_summary, created_at, updated_at"
    )
    .eq(isUuid ? "id" : "share_slug", idOrSlug)
    .or(ownerFilter)
    .maybeSingle();

  if (sessionError) return unavailable();
  if (!session) return notFound();

  const history = await loadResearchHistory(db, session.id, session.turn_count).catch(() => null);
  if (!history) return unavailable();

  return NextResponse.json({
    session: history.containsRemovedSources ? {
      ...session,
      share_slug: session.id,
      title: "Research report",
      latest_summary: null,
      total_verified_sources: 0,
    } : session,
    turns: history.turns,
  }, { headers });
}
