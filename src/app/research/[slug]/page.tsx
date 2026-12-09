import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { loadResearchHistory } from "@/lib/intelligence/research-history";
import {
  getResearchViewer,
  researchOwnerFilter,
} from "@/lib/intelligence/session-access";
import { IntelligenceWorkspace } from "@/components/intelligence/intelligence-workspace";
import type {
  AdaptiveIntelligenceReport,
  RelevanceEvaluatedPost,
  ResearchIntentPlan,
  ResearchTurnResult,
  SearchRoundLog,
  UserBusinessContext,
} from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Research Report",
  robots: { index: false, follow: false },
};

export default async function ResearchReportPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { user, viewer } = await getResearchViewer();
  const ownerFilter = researchOwnerFilter(viewer);
  const db = createServiceRoleClient();
  if (!db || !ownerFilter) notFound();

  const isUuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(slug);
  const { data: session } = await db
    .from("research_sessions")
    .select("id, business_context, turn_count")
    .eq(isUuid ? "id" : "share_slug", slug)
    .or(ownerFilter)
    .maybeSingle();
  if (!session) notFound();

  const history = await loadResearchHistory(db, session.id, session.turn_count).catch(() => null);
  if (!history) {
    return <p className="research-shell research-space" role="status">Research history is temporarily unavailable.</p>;
  }

  const hydratedTurns: ResearchTurnResult[] = history.turns.map((t) => ({
    sessionId: history.containsRemovedSources ? "" : String(session.id),
    shareSlug: String(session.id),
    turnId: String(t.id),
    turnIndex: Number(t.turn_index),
    userPrompt: String(t.user_prompt),
    intentPlan: (t.intent_plan ?? {}) as ResearchIntentPlan,
    searchRounds: (t.search_rounds ?? []) as SearchRoundLog[],
    report: (t.report ?? {}) as AdaptiveIntelligenceReport,
    verifiedSources: (t.verified_sources ?? []) as RelevanceEvaluatedPost[],
    discoveredCreators: (t.discovered_creators ?? []) as ResearchTurnResult["discoveredCreators"],
    reusedDbCount: Number(t.reused_db_count ?? 0),
    liveFetchedCount: Number(t.live_fetched_count ?? 0),
    rejectedIrrelevantCount: Number(t.rejected_irrelevant_count ?? 0),
    refinedSearchPerformed: Boolean(t.refined_search_performed),
    modelUsed: String(t.model_used ?? "grok-4.20-0309-non-reasoning"),
    xaiCostUsd: Number(t.xai_cost_usd ?? 0),
    durationMs: Number(t.duration_ms ?? 0),
    createdAt: String(t.created_at),
  }));

  return (
    <IntelligenceWorkspace
      mode="shared"
      isSignedIn={Boolean(user)}
      initialSessionId={history.containsRemovedSources ? null : String(session.id)}
      initialTurns={hydratedTurns}
      initialBusinessProfile={(session.business_context ?? null) as UserBusinessContext | null}
    />
  );
}
