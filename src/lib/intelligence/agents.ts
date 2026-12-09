import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";
import { runAutonomousIntelligenceResearch } from "@/lib/intelligence/engine";
import { getIntelligencePolicy } from "@/lib/config/intelligence-policy";
import type { IntelligenceBriefingRecord } from "@/lib/intelligence/types";

interface AgentMission {
  briefingType: IntelligenceBriefingRecord["briefing_type"];
  topicSlug: string | null;
  prompt: string;
}

const AUTONOMOUS_AGENT_MISSIONS: AgentMission[] = [
  {
    briefingType: "trending_now",
    topicSlug: "ai-tools",
    prompt:
      "What are the most important emerging trends, debates, and breakthroughs in AI tools, AI agents, and business automation on X right now? Identify recurring themes across multiple independent creators and actionable content opportunities.",
  },
  {
    briefingType: "content_opportunities",
    topicSlug: "seo",
    prompt:
      "Find high-engagement discussions and emerging content opportunities in SEO, organic search, and AI search optimization (AEO/GEO) this week. Reject unrelated spam and identify specific topics, hooks, and content ideas for marketers and business owners.",
  },
  {
    briefingType: "controversial_discussions",
    topicSlug: "founders",
    prompt:
      "What controversial opinions, heated debates, and recurring audience frustrations are entrepreneurs, agency owners, and creators discussing on X right now? Surface notable lesser-known voices and winning hook patterns.",
  },
];

export async function runSingleIntelligenceAgentMission(
  mission: AgentMission,
  options?: { forceLiveSearch?: boolean }
): Promise<{
  briefingId: string | null;
  briefingType: string;
  verifiedSources: number;
  discoveredCreators: number;
  costUsd: number;
  skippedFresh?: boolean;
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  const result = await runAutonomousIntelligenceResearch({
    prompt: mission.prompt,
    forceLiveSearch: Boolean(options?.forceLiveSearch),
    bypassCache: true,
    agentType: `agent_${mission.briefingType}`,
  });

  // Deactivate stale active briefings of the same type before inserting fresh one
  await db
    .from("intelligence_briefings")
    .update({ is_active: false })
    .eq("briefing_type", mission.briefingType)
    .is("user_id", null)
    .eq("is_active", true);

  const supportingSources = result.verifiedSources.slice(0, 8).map((s) => ({
    authorUsername: s.authorUsername,
    canonicalUrl: s.canonicalUrl,
    excerpt: s.text.slice(0, 220),
    impressions: s.impressions,
    likes: s.likes,
    publishedAt: s.publishedAt,
  }));

  const { data: inserted } = await db
    .from("intelligence_briefings")
    .insert({
      briefing_type: mission.briefingType,
      user_id: null,
      topic_slug: mission.topicSlug,
      title: result.report.headline,
      executive_summary: result.report.executiveSummary,
      structured_findings: {
        sessionShareSlug: result.shareSlug,
        keyDiscoveries: result.report.keyDiscoveries,
        emergingTopics: result.report.emergingTopics ?? [],
        recurringNarratives: result.report.recurringNarratives ?? [],
        winningHooks: result.report.winningHooks ?? [],
        controversialOpinions: result.report.controversialOpinions ?? [],
        audienceFrustrations: result.report.audienceFrustrations ?? [],
        contentOpportunities: result.report.contentOpportunities,
        notableCreators: result.report.notableCreators ?? [],
        followUpSuggestions: result.report.followUpSuggestions,
        rejectedIrrelevantCount: result.rejectedIrrelevantCount,
        refinedSearchPerformed: result.refinedSearchPerformed,
      },
      supporting_sources: supportingSources,
      confidence_note: result.report.factVsAiNotice,
      model_used: result.modelUsed,
      xai_cost_usd: result.xaiCostUsd,
      is_active: true,
      generated_at: new Date().toISOString(),
    })
    .select("id")
    .maybeSingle();

  return {
    briefingId: inserted?.id ? String(inserted.id) : null,
    briefingType: mission.briefingType,
    verifiedSources: result.verifiedSources.length,
    discoveredCreators: result.discoveredCreators.length,
    costUsd: result.xaiCostUsd,
  };
}

/**
 * Runs ONE autonomous background intelligence agent rotation per scheduled interval
 * governed dynamically by the owner's `agentRefreshHours` setting in `/admin`.
 * Skips at $0.00 API cost if the most recent briefing refresh is within the configured interval.
 */
export async function runAutonomousAgentCycle(
  specificType?: IntelligenceBriefingRecord["briefing_type"],
  options?: { force?: boolean }
): Promise<{
  executedMission: string;
  briefingId: string | null;
  verifiedSources: number;
  discoveredCreators: number;
  costUsd: number;
  skippedFresh?: boolean;
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  const policy = await getIntelligencePolicy();
  // Allow 5-minute clock skew tolerance on hourly cron ticks
  const refreshWindowMs = Math.max(1, policy.agentRefreshHours) * 3_600_000 - 5 * 60_000;

  const { data: existing } = await db
    .from("intelligence_briefings")
    .select("id, briefing_type, generated_at")
    .is("user_id", null)
    .eq("is_active", true);

  const lastRunByType = new Map(
    (existing ?? []).map((r) => [
      String(r.briefing_type),
      { id: String(r.id), generatedAtMs: new Date(String(r.generated_at)).getTime() },
    ])
  );

  // If no specific type requested, gate total cadence by the most recent global briefing generation
  // so 3 missions don't all fire on consecutive hours when owner chose e.g. every 6 hours
  const mostRecentGlobalMs = Math.max(
    0,
    ...Array.from(lastRunByType.values()).map((v) => v.generatedAtMs)
  );
  const allMissionsHaveBriefings = AUTONOMOUS_AGENT_MISSIONS.every((m) =>
    lastRunByType.has(m.briefingType)
  );

  let mission: AgentMission | undefined;
  if (specificType) {
    mission = AUTONOMOUS_AGENT_MISSIONS.find((m) => m.briefingType === specificType);
  }

  if (!mission) {
    mission = [...AUTONOMOUS_AGENT_MISSIONS].sort((a, b) => {
      const ta = lastRunByType.get(a.briefingType)?.generatedAtMs ?? 0;
      const tb = lastRunByType.get(b.briefingType)?.generatedAtMs ?? 0;
      return ta - tb;
    })[0]!;
  }

  const lastEntry = lastRunByType.get(mission.briefingType);
  const withinGlobalCadence =
    !specificType &&
    allMissionsHaveBriefings &&
    mostRecentGlobalMs > 0 &&
    Date.now() - mostRecentGlobalMs < refreshWindowMs;
  const withinMissionCadence =
    Boolean(specificType) &&
    lastEntry !== undefined &&
    Date.now() - lastEntry.generatedAtMs < refreshWindowMs;

  if (!options?.force && (withinGlobalCadence || withinMissionCadence)) {
    return {
      executedMission: mission.briefingType,
      briefingId: lastEntry?.id ?? null,
      verifiedSources: 0,
      discoveredCreators: 0,
      costUsd: 0,
      skippedFresh: true,
    };
  }

  const res = await runSingleIntelligenceAgentMission(mission, {
    forceLiveSearch: Boolean(options?.force),
  });

  await db.from("audit_events").insert({
    actor_type: "cron",
    action: "autonomous_intelligence_agent_completed",
    target_type: "intelligence_briefing",
    target_id: res.briefingId,
    metadata: {
      briefingType: res.briefingType,
      verifiedSources: res.verifiedSources,
      discoveredCreators: res.discoveredCreators,
      costUsd: res.costUsd,
    },
  });

  return {
    executedMission: mission.briefingType,
    ...res,
  };
}

export async function getActiveHomepageBriefings(
  userId?: string | null
): Promise<IntelligenceBriefingRecord[]> {
  const db = createServiceRoleClient();
  if (!db) return [];

  const { data } = await db
    .from("intelligence_briefings")
    .select(
      "id, briefing_type, topic_slug, title, executive_summary, structured_findings, supporting_sources, confidence_note, generated_at"
    )
    .eq("is_active", true)
    .or(userId ? `user_id.is.null,user_id.eq.${userId}` : "user_id.is.null")
    .order("generated_at", { ascending: false })
    .limit(6);

  return (data ?? []).map((r) => ({
    id: String(r.id),
    briefing_type: r.briefing_type as IntelligenceBriefingRecord["briefing_type"],
    topic_slug: (r.topic_slug as string | null) ?? null,
    title: String(r.title),
    executive_summary: String(r.executive_summary),
    structured_findings: (r.structured_findings ?? {}) as Record<string, unknown>,
    supporting_sources: Array.isArray(r.supporting_sources)
      ? (r.supporting_sources as IntelligenceBriefingRecord["supporting_sources"])
      : [],
    confidence_note: String(r.confidence_note ?? ""),
    generated_at: String(r.generated_at),
  }));
}
