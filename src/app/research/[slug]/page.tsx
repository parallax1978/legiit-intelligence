import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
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

async function loadSharedSession(slug: string) {
  const db = createServiceRoleClient();
  if (!db) return null;

  const { data: sess } = await db
    .from("research_sessions")
    .select("*")
    .eq("share_slug", slug)
    .maybeSingle();

  if (!sess) return null;

  const { data: turns } = await db
    .from("research_turns")
    .select("*")
    .eq("session_id", sess.id)
    .order("turn_index", { ascending: true });

  return { session: sess, turns: turns ?? [] };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const bundle = await loadSharedSession(slug);
  if (!bundle) return { title: "Research Report Not Found", robots: { index: false } };

  const isSubstantive = Number(bundle.session.total_verified_sources ?? 0) >= 3;
  return {
    title: String(bundle.session.title),
    description: String(bundle.session.latest_summary ?? "").slice(0, 160),
    alternates: { canonical: `/research/${encodeURIComponent(slug)}` },
    robots: isSubstantive ? { index: true, follow: true } : { index: false, follow: true },
  };
}

export default async function SharedResearchReportPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const bundle = await loadSharedSession(slug);
  if (!bundle) notFound();

  const user = await getCurrentUserProfile();
  if (!bundle.session.is_public && (!user || user.id !== bundle.session.user_id)) {
    notFound();
  }

  const hydratedTurns: ResearchTurnResult[] = bundle.turns.map((t) => ({
    sessionId: String(bundle.session.id),
    shareSlug: String(bundle.session.share_slug),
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
      initialSessionId={String(bundle.session.id)}
      initialShareSlug={String(bundle.session.share_slug)}
      initialTurns={hydratedTurns}
      initialBusinessProfile={(bundle.session.business_context ?? null) as UserBusinessContext | null}
    />
  );
}
