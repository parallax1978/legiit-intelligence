import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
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
const BRIEFING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MINIMUM_BRIEFING_AUTHORS = 3;
const FIRST_ATTEMPT_INTERVAL_MS = 4 * 60_000;

const AUTONOMOUS_AGENT_MISSIONS: AgentMission[] = [
  {
    briefingType: "trending_now",
    topicSlug: "ai-tools",
    prompt:
      "What new use cases or sticking points are practitioners reporting about AI tools and business automation on X this week? Cite at least two independent authors per recurring finding and explain a practical next step.",
  },
  {
    briefingType: "content_opportunities",
    topicSlug: "seo",
    prompt:
      "What should I create about SEO today? Find a recurring SEO or AI search problem from recent posts on X. Cite at least two independent authors in the finding and suggest a specific topic a marketer could publish about.",
  },
  {
    briefingType: "controversial_discussions",
    topicSlug: "founders",
    prompt:
      "What practical decisions are entrepreneurs, agency owners, and creators disagreeing about on X this week? Cite independent authors on different sides of the debate and show what a business owner can learn from their disagreement.",
  },
];

function isConvergentFinding(finding: unknown, authorByUrl: ReadonlyMap<string, string>): boolean {
  if (!finding || typeof finding !== "object" || !("sourceUrls" in finding) || !Array.isArray(finding.sourceUrls)) {
    return false;
  }

  const authors = new Set<string>();
  for (const url of finding.sourceUrls) {
    const author = typeof url === "string" ? authorByUrl.get(url) : undefined;
    if (author) authors.add(author);
  }
  return authors.size >= 2;
}

export async function runSingleIntelligenceAgentMission(
  mission: AgentMission,
  options?: { forceLiveSearch?: boolean }
): Promise<{
  briefingId: string | null;
  briefingType: string;
  verifiedSources: number;
  discoveredCreators: number;
  costUsd: number;
  skipReason?: "insufficient_evidence" | "sources_not_indexed";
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

  const sourcesByUrl = new Map(result.verifiedSources.map((source) => [source.canonicalUrl, source]));
  const authorByUrl = new Map([...sourcesByUrl.values()].map((source) =>
    [source.canonicalUrl, source.authorUsername.toLowerCase()]
  ));
  const authors = new Set(authorByUrl.values());
  const convergentFinding = result.report.keyDiscoveries.find((finding) =>
    isConvergentFinding(finding, authorByUrl)
  );
  const summary = {
    briefingType: mission.briefingType,
    verifiedSources: result.verifiedSources.length,
    discoveredCreators: result.discoveredCreators.length,
    costUsd: result.xaiCostUsd,
  };
  if (result.report.evidenceStatus !== "grounded" || authors.size < MINIMUM_BRIEFING_AUTHORS || !convergentFinding) {
    return { ...summary, briefingId: null, skipReason: "insufficient_evidence" };
  }

  const activeUrls = await getActiveSourceUrls(db, [...sourcesByUrl.keys()]);
  if (activeUrls.size !== sourcesByUrl.size) {
    return { ...summary, briefingId: null, skipReason: "sources_not_indexed" };
  }

  const supportingSources = [...sourcesByUrl.values()].map((s) => ({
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
      executive_summary: convergentFinding.finding,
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
  skipReason?: "insufficient_evidence" | "sources_not_indexed" | "already_claimed";
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  const policy = await getIntelligencePolicy();
  const refreshWindowMs = Math.max(1, policy.agentRefreshHours) * 3_600_000;

  const [existing, { data: runtimeRow, error: runtimeError }] =
    await Promise.all([
      loadEligibleBriefingRows(db),
      db
        .from("system_settings")
        .select("value")
        .eq("key", BRIEFING_RUNTIME_KEY)
        .maybeSingle(),
    ]);
  if (runtimeError) {
    throw new Error("Could not read the briefing schedule.");
  }
  const runtime = runtimeRow?.value as BriefingRuntimeState | undefined;
  const attemptedByType = runtime?.attemptedByType ?? {};

  const lastRunByType = new Map<string, { id: string; generatedAtMs: number }>();
  for (const row of existing) {
    if (!lastRunByType.has(row.briefing_type)) {
      lastRunByType.set(row.briefing_type, { id: row.id, generatedAtMs: Date.parse(row.generated_at) });
    }
  }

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
  const firstAttempt = !specificType && !lastEntry && !attemptedByType[mission.briefingType];
  // Give each missing slot one prompt attempt after rollout. All retries use the owner's cadence.
  const cadenceMs = firstAttempt ? FIRST_ATTEMPT_INTERVAL_MS : refreshWindowMs;
  const lastRunMs = specificType ? lastMissionRun(mission.briefingType) : mostRecentGlobalMs;
  const withinCadence = now - lastRunMs < cadenceMs;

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

async function getActiveSourceUrls(db: SupabaseClient, links: string[]): Promise<Set<string>> {
  if (!links.length) return new Set();

  const active = new Set<string>();
  // Bound the size of each PostgREST query URL.
  for (let start = 0; start < links.length; start += 40) {
    const { data, error } = await db
      .from("posts")
      .select("canonical_url")
      .eq("deletion_state", "active")
      .in("canonical_url", links.slice(start, start + 40));
    if (error) throw new Error("Could not verify briefing sources against indexed posts.");
    for (const row of data ?? []) active.add(row.canonical_url);
  }
  return active;
}

async function loadEligibleBriefingRows(db: SupabaseClient, userId?: string | null) {
  const { data, error } = await db
    .from("intelligence_briefings")
    .select(
      "id, user_id, briefing_type, topic_slug, title, executive_summary, structured_findings, supporting_sources, confidence_note, generated_at"
    )
    .eq("is_active", true)
    .eq("structured_findings->>evidenceStatus", "grounded")
    .gte("generated_at", new Date(Date.now() - BRIEFING_MAX_AGE_MS).toISOString())
    .or(userId ? `user_id.is.null,user_id.eq.${userId}` : "user_id.is.null")
    .order("generated_at", { ascending: false })
    .limit(24);
  if (error) throw new Error("Could not read current intelligence briefings.");

  const linksById = new Map<string, string[]>();
  for (const row of data ?? []) {
    const sources = Array.isArray(row.supporting_sources) ? row.supporting_sources : [];
    const authorByUrl = new Map<string, string>();
    for (const source of sources) {
      if (typeof source?.canonicalUrl === "string" && typeof source?.authorUsername === "string") {
        authorByUrl.set(source.canonicalUrl, source.authorUsername.toLowerCase());
      }
    }
    const authors = new Set(authorByUrl.values());
    const findings: unknown[] = Array.isArray(row.structured_findings?.keyDiscoveries)
      ? row.structured_findings.keyDiscoveries
      : [];
    const citedSummary = findings.some((finding) =>
      finding && typeof finding === "object" && "finding" in finding &&
      finding.finding === row.executive_summary && isConvergentFinding(finding, authorByUrl)
    );
    if (authorByUrl.size === sources.length && authors.size >= MINIMUM_BRIEFING_AUTHORS && citedSummary) {
      linksById.set(row.id, [...authorByUrl.keys()]);
    }
  }

  const links = [...new Set([...linksById.values()].flat())];
  const activeUrls = await getActiveSourceUrls(db, links);
  return (data ?? []).filter((row) => linksById.get(row.id)?.every((link) => activeUrls.has(link)));
}

export async function getActiveHomepageBriefings(
  userId?: string | null
): Promise<IntelligenceBriefingRecord[]> {
  const db = createServiceRoleClient();
  if (!db) return [];

  const rows = await loadEligibleBriefingRows(db, userId).catch((error: Error) => {
    console.error(error.message);
    return [];
  });
  const latestByType = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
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
