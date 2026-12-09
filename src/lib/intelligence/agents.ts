import "server-only";
import { randomUUID } from "node:crypto";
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

interface BriefingRuntimeState {
  claimId: string;
  lastAttemptAt: number;
  attemptedByType: Record<string, number>;
}

const BRIEFING_RUNTIME_KEY = "briefing_runtime_state";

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
  skipReason?: "insufficient_evidence";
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

  const verifiedUrls = new Set(result.verifiedSources.map((source) => source.canonicalUrl));
  const authors = new Set(result.verifiedSources.map((source) => source.authorUsername.toLowerCase()));
  const hasCitedFinding = result.report.keyDiscoveries.some((finding) =>
    (finding.sourceUrls ?? []).some((url) => verifiedUrls.has(url))
  );
  const summary = {
    briefingType: mission.briefingType,
    verifiedSources: result.verifiedSources.length,
    discoveredCreators: result.discoveredCreators.length,
    costUsd: result.xaiCostUsd,
  };
  if (result.report.evidenceStatus !== "grounded" || authors.size < 3 || !hasCitedFinding) {
    return { ...summary, briefingId: null, skipReason: "insufficient_evidence" };
  }

  const supportingSources = result.verifiedSources.map((s) => ({
    authorUsername: s.authorUsername,
    canonicalUrl: s.canonicalUrl,
    excerpt: s.text.slice(0, 220),
    impressions: s.impressions,
    likes: s.likes,
    publishedAt: s.publishedAt,
  }));

  const generatedAt = new Date().toISOString();
  const { data: inserted, error: insertError } = await db
    .from("intelligence_briefings")
    .insert({
      briefing_type: mission.briefingType,
      user_id: null,
      topic_slug: mission.topicSlug,
      title: result.report.headline,
      executive_summary: result.report.executiveSummary,
      structured_findings: {
        evidenceStatus: result.report.evidenceStatus,
        evidenceNote: result.report.evidenceNote,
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
      generated_at: generatedAt,
    })
    .select("id")
    .maybeSingle();

  if (insertError || !inserted) {
    throw new Error("Could not publish the completed intelligence briefing.");
  }

  // Readers select the newest active result even if this cleanup fails.
  const { error: retireError } = await db
    .from("intelligence_briefings")
    .update({ is_active: false })
    .eq("briefing_type", mission.briefingType)
    .is("user_id", null)
    .eq("is_active", true)
    .lt("generated_at", generatedAt);
  if (retireError) {
    console.error("Could not retire an older intelligence briefing.", retireError.message);
  }

  return { ...summary, briefingId: String(inserted.id) };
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
  skipReason?: "insufficient_evidence" | "already_claimed";
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  const policy = await getIntelligencePolicy();
  // Allow 5-minute clock skew tolerance on hourly cron ticks
  const refreshWindowMs = Math.max(1, policy.agentRefreshHours) * 3_600_000 - 5 * 60_000;

  const [{ data: existing, error: briefingsError }, { data: runtimeRow, error: runtimeError }] =
    await Promise.all([
      db
        .from("intelligence_briefings")
        .select("id, briefing_type, generated_at")
        .is("user_id", null)
        .eq("is_active", true)
        .order("generated_at", { ascending: true }),
      db
        .from("system_settings")
        .select("value")
        .eq("key", BRIEFING_RUNTIME_KEY)
        .maybeSingle(),
    ]);
  if (briefingsError || runtimeError) {
    throw new Error("Could not read the briefing schedule.");
  }
  const runtime = runtimeRow?.value as BriefingRuntimeState | undefined;
  const attemptedByType = runtime?.attemptedByType ?? {};

  const lastRunByType = new Map(
    (existing ?? []).map((r) => [
      String(r.briefing_type),
      { id: String(r.id), generatedAtMs: new Date(String(r.generated_at)).getTime() },
    ])
  );

  // A thin or failed briefing also uses the schedule slot.
  const mostRecentGlobalMs = Math.max(
    runtime?.lastAttemptAt ?? 0,
    ...Array.from(lastRunByType.values()).map((v) => v.generatedAtMs)
  );
  const lastMissionRun = (type: string) =>
    Math.max(lastRunByType.get(type)?.generatedAtMs ?? 0, attemptedByType[type] ?? 0);

  let mission: AgentMission | undefined;
  if (specificType) {
    mission = AUTONOMOUS_AGENT_MISSIONS.find((m) => m.briefingType === specificType);
  }

  if (!mission) {
    mission = [...AUTONOMOUS_AGENT_MISSIONS].sort((a, b) => {
      return lastMissionRun(a.briefingType) - lastMissionRun(b.briefingType);
    })[0]!;
  }

  const lastEntry = lastRunByType.get(mission.briefingType);
  const now = Date.now();
  const withinCadence =
    now - (specificType ? lastMissionRun(mission.briefingType) : mostRecentGlobalMs) < refreshWindowMs;

  const skipped = {
    executedMission: mission.briefingType,
    briefingId: lastEntry?.id ?? null,
    verifiedSources: 0,
    discoveredCreators: 0,
    costUsd: 0,
  };
  if (!options?.force && withinCadence) {
    return { ...skipped, skippedFresh: true };
  }
  if (runtime?.lastAttemptAt && now - runtime.lastAttemptAt < 60_000) {
    return { ...skipped, skipReason: "already_claimed" };
  }

  const value: BriefingRuntimeState = {
    claimId: randomUUID(),
    lastAttemptAt: now,
    attemptedByType: { ...attemptedByType, [mission.briefingType]: now },
  };
  const claim = runtime
    ? db
        .from("system_settings")
        .update({ value, updated_at: new Date(now).toISOString() })
        .eq("key", BRIEFING_RUNTIME_KEY)
        .eq("value->>claimId", runtime.claimId)
    : db
        .from("system_settings")
        .upsert({ key: BRIEFING_RUNTIME_KEY, value }, { onConflict: "key", ignoreDuplicates: true });
  const { data: claimed, error: claimError } = await claim.select("key").maybeSingle();
  if (claimError) throw new Error("Could not reserve the briefing attempt.");
  if (!claimed) {
    return { ...skipped, skipReason: "already_claimed" };
  }

  const res = await runSingleIntelligenceAgentMission(mission, {
    forceLiveSearch: Boolean(options?.force),
  });

  await db.from("audit_events").insert({
    actor_type: "cron",
    action: res.briefingId ? "autonomous_intelligence_agent_completed" : "autonomous_intelligence_agent_skipped",
    target_type: "intelligence_briefing",
    target_id: res.briefingId,
    metadata: {
      briefingType: res.briefingType,
      verifiedSources: res.verifiedSources,
      discoveredCreators: res.discoveredCreators,
      costUsd: res.costUsd,
      skipReason: res.skipReason,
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
      "id, user_id, briefing_type, topic_slug, title, executive_summary, structured_findings, supporting_sources, confidence_note, generated_at"
    )
    .eq("is_active", true)
    .eq("structured_findings->>evidenceStatus", "grounded")
    .gte("generated_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .or(userId ? `user_id.is.null,user_id.eq.${userId}` : "user_id.is.null")
    .order("generated_at", { ascending: false })
    .limit(24);

  const linksById = new Map<string, string[]>();
  for (const row of data ?? []) {
    const sources = Array.isArray(row.supporting_sources) ? row.supporting_sources : [];
    const links = sources.flatMap((source) =>
      typeof source?.canonicalUrl === "string" ? [source.canonicalUrl] : []
    );
    if (links.length === sources.length && links.length >= 3) linksById.set(row.id, links);
  }

  const links = [...new Set([...linksById.values()].flat())];
  if (!links.length) return [];
  const { data: activeSources, error: activeSourceError } = await db
    .from("posts")
    .select("canonical_url")
    .eq("deletion_state", "active")
    .in("canonical_url", links);
  if (activeSourceError) return [];
  const activeUrls = new Set((activeSources ?? []).map((source) => source.canonical_url));

  const latestByType = new Map<string, NonNullable<typeof data>[number]>();
  for (const row of data ?? []) {
    const rowLinks = linksById.get(row.id);
    if (!rowLinks || !rowLinks.every((link) => activeUrls.has(link))) continue;
    const key = `${row.user_id ?? "public"}:${row.briefing_type}`;
    if (!latestByType.has(key)) latestByType.set(key, row);
  }
  return [...latestByType.values()].slice(0, 6).map((r) => {
    const findings = { ...(r.structured_findings as Record<string, unknown> | null) };
    delete findings.sessionShareSlug;
    return {
      id: String(r.id),
      briefing_type: r.briefing_type as IntelligenceBriefingRecord["briefing_type"],
      topic_slug: (r.topic_slug as string | null) ?? null,
      title: String(r.title),
      executive_summary: String(r.executive_summary),
      structured_findings: findings,
      supporting_sources: Array.isArray(r.supporting_sources)
        ? (r.supporting_sources as IntelligenceBriefingRecord["supporting_sources"])
        : [],
      confidence_note: String(r.confidence_note ?? ""),
      generated_at: String(r.generated_at),
    };
  });
}
