import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import {
  getResearchViewer,
  PRIVATE_RESEARCH_HEADERS,
  researchOwnerFilter,
} from "@/lib/intelligence/session-access";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = createServiceRoleClient();
  const { viewer } = await getResearchViewer();
  const ownerFilter = researchOwnerFilter(viewer);
  const options = { headers: PRIVATE_RESEARCH_HEADERS };
  if (!db || !ownerFilter) return NextResponse.json({ sessions: [] }, options);

  const { data, error } = await db
    .from("research_sessions")
    .select(
      "id, share_slug:id, title:initial_objective, initial_objective, turn_count, created_at, updated_at"
    )
    .or(ownerFilter)
    .order("updated_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json(
      { error: "Research history is temporarily unavailable." },
      { ...options, status: 503 }
    );
  }

  return NextResponse.json({ sessions: data ?? [] }, options);
}
