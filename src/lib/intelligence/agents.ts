import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";
import { runAutonomousIntelligenceResearch } from "@/lib/intelligence/engine";
import { getIntelligencePolicy } from "@/lib/config/intelligence-policy";
import { loadRecentlyQualifiedArchive } from "@/lib/intelligence/qualified-archive";
import {
  isPerformanceProofForPost,
  isPerformanceQualification,
  isQualifiedPerformanceSource,
  parsePerformancePostLink,
  PERFORMANCE_QUALIFICATION_VERSION,
} from "@/lib/intelligence/performance-proof";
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
  performanceVersion?: number;
}

const BRIEFING_RUNTIME_KEY = "briefing_runtime_state_performance_v5";
const BRIEFING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MINIMUM_BRIEFING_AUTHORS = 3;
const FIRST_ATTEMPT_INTERVAL_MS = 4 * 60_000;
const SPOTLIGHT_CONFIDENCE_NOTE = "One X post met the performance standard. This is an idea to test based on that example.";

const AUTONOMOUS_AGENT_MISSIONS: AgentMission[] = [
  {
    briefingType: "content_opportunities",
    topicSlug: "seo",
    prompt:
      "What should I create about SEO today? Look for SEO or AI search problems in recent posts earning an unusually strong response on X. Cite two independent authors for a recurring claim. If only one example qualifies, suggest one idea inspired by that example.",
  },
  {
    briefingType: "trending_now",
    topicSlug: "ai-tools",
    prompt:
      "What AI tools or automation use cases are earning an unusually strong response on X this week? Look for smaller practitioners with evidence of outperformance. Cite at least two independent authors per recurring finding and explain a practical next step.",
  },
  {
    briefingType: "controversial_discussions",
    topicSlug: "founders",
    prompt:
      "What practical decisions are entrepreneurs, agency owners, and creators disagreeing about in unusually high-performing X posts this week? Cite independent authors on different sides of the debate and show what a business owner can learn from their disagreement.",
  },
];

function isConvergentFinding(finding: unknown, authorByUrl: ReadonlyMap<string, string>): boolean {
  if (!finding || typeof finding !== "object" || !("sourceUrls" in finding) || !Array.isArray(finding.sourceUrls)) {
    return false;
  }

  const authors = new Set<string>();
  for (const url of finding.sourceUrls) {
    const author = typeof url === "string" ? authorByUrl.get(url) : undefined;
    if (!author) return false;
    authors.add(author);
  }
  return authors.size >= 2;
}

function validFindingCitations<T extends { sourceUrls: string[] }>(
  findings: T[] | undefined,
  sourceUrls: ReadonlySet<string>,
): T[] {
  return (findings ?? []).filter((finding) =>
    finding.sourceUrls.length > 0 && finding.sourceUrls.every((url) => sourceUrls.has(url))
  );
}

function contentSpotlight(ideas: unknown, sourceUrl: string) {
  if (!Array.isArray(ideas)) return null;
  for (const idea of ideas) {
    if (typeof idea?.proposedTopic !== "string" || !idea.proposedTopic.trim() ||
        typeof idea.suggestedHook !== "string" || !idea.suggestedHook.trim() ||
        typeof idea.recommendedFormat !== "string" || !idea.recommendedFormat.trim() ||
        !Array.isArray(idea.supportingSourceUrls) || idea.supportingSourceUrls.length !== 1 ||
        idea.supportingSourceUrls[0] !== sourceUrl) continue;

    return {
      proposedTopic: idea.proposedTopic.trim(),
      suggestedHook: idea.suggestedHook.trim(),
      recommendedFormat: idea.recommendedFormat.trim(),
      supportingSourceUrls: [sourceUrl],
    };
  }
  return null;
}

interface BriefingEvidenceLinks {
  sources: string[];
  comparators: string[];
}

interface IndexedSourceState {
  canonicalUrl: string;
  active: boolean;
}

function evidenceIsAvailable(
  links: BriefingEvidenceLinks,
  indexedStates: ReadonlyMap<string, IndexedSourceState>,
): boolean {
  return links.sources.every((url) => {
    const link = parsePerformancePostLink(url);
    const indexed = link && indexedStates.get(link.id);
    return indexed && indexed.active && indexed.canonicalUrl === url;
  }) && links.comparators.every((url) => {
    const link = parsePerformancePostLink(url);
    return link && indexedStates.get(link.id)?.active !== false;
  });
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

  const qualified = result.verifiedSources.filter(isQualifiedPerformanceSource);
  const sourcesByUrl = new Map(qualified.map((source) => [source.canonicalUrl, source]));
  const sourceUrls = new Set(sourcesByUrl.keys());
  const findings = validFindingCitations(result.report.keyDiscoveries, sourceUrls);
  const authorByUrl = new Map([...sourcesByUrl.values()].map((source) =>
    [source.canonicalUrl, source.authorUsername.toLowerCase()]
  ));
  const authors = new Set(authorByUrl.values());
  const convergentFinding = authors.size >= MINIMUM_BRIEFING_AUTHORS
    ? findings.find((finding) => isConvergentFinding(finding, authorByUrl))
    : undefined;
  const spotlightSource = qualified.length === 1 ? qualified[0] : undefined;
  const spotlight = mission.briefingType === "content_opportunities" && spotlightSource
    ? contentSpotlight(result.report.contentOpportunities, spotlightSource.canonicalUrl)
    : null;
  const summary = {
    briefingType: mission.briefingType,
    verifiedSources: qualified.length,
    discoveredCreators: result.discoveredCreators.length,
    costUsd: result.xaiCostUsd,
  };
  if (result.report.evidenceStatus !== "grounded" || (!convergentFinding && !spotlight)) {
    return { ...summary, briefingId: null, skipReason: "insufficient_evidence" };
  }

  const comparators = qualified.flatMap((source) =>
    source.performanceQualification.comparator?.sourceUrls ?? []
  );
  const links = { sources: [...sourceUrls], comparators };
  const indexedStates = await getSourceIndexStates(db, [...links.sources, ...links.comparators]);
  if (!evidenceIsAvailable(links, indexedStates)) {
    return { ...summary, briefingId: null, skipReason: "sources_not_indexed" };
  }

  const supportingSources = [...sourcesByUrl.values()].map((s) => ({
    authorUsername: s.authorUsername,
    canonicalUrl: s.canonicalUrl,
    excerpt: s.text.slice(0, 220),
    impressions: s.impressions,
    likes: s.likes,
    reposts: s.reposts,
    publishedAt: s.publishedAt,
    metricsObservedAt: s.metricsObservedAt,
    citationUrl: s.citationUrl,
    performanceQualification: s.performanceQualification,
  }));

  const generatedAt = new Date().toISOString();
  const { data: inserted, error: insertError } = await db
    .from("intelligence_briefings")
    .insert({
      briefing_type: mission.briefingType,
      user_id: null,
      topic_slug: mission.topicSlug,
      title: spotlight?.proposedTopic ?? result.report.headline,
      executive_summary: spotlight?.proposedTopic ?? convergentFinding?.finding,
      structured_findings: {
        evidenceStatus: result.report.evidenceStatus,
        evidenceNote: result.report.evidenceNote,
        performanceVersion: PERFORMANCE_QUALIFICATION_VERSION,
        ...(spotlight ? {
          evidenceMode: "single_example",
          contentOpportunities: [spotlight],
        } : {
          keyDiscoveries: findings,
          emergingTopics: validFindingCitations(result.report.emergingTopics, sourceUrls),
          recurringNarratives: validFindingCitations(result.report.recurringNarratives, sourceUrls),
          winningHooks: validFindingCitations(result.report.winningHooks, sourceUrls),
          controversialOpinions: validFindingCitations(result.report.controversialOpinions, sourceUrls),
          audienceFrustrations: validFindingCitations(result.report.audienceFrustrations, sourceUrls),
          contentOpportunities: (result.report.contentOpportunities ?? []).filter((opportunity) =>
            opportunity.supportingSourceUrls.length > 0 &&
            opportunity.supportingSourceUrls.every((url) => sourceUrls.has(url))
          ),
          notableCreators: (result.report.notableCreators ?? []).filter((creator) =>
            authors.has(creator.username.toLowerCase())
          ),
          followUpSuggestions: result.report.followUpSuggestions,
        }),
        rejectedIrrelevantCount: result.rejectedIrrelevantCount,
        refinedSearchPerformed: result.refinedSearchPerformed,
      },
      supporting_sources: supportingSources,
      confidence_note: spotlight ? SPOTLIGHT_CONFIDENCE_NOTE : result.report.factVsAiNotice,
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

  // A single example only retires earlier spotlights. An eligible multi-author brief takes precedence.
  const retire = db
    .from("intelligence_briefings")
    .update({ is_active: false })
    .eq("briefing_type", mission.briefingType)
    .is("user_id", null)
    .eq("is_active", true)
    .lt("generated_at", generatedAt);
  if (spotlight) retire.eq("structured_findings->>evidenceMode", "single_example");
  const { error: retireError } = await retire;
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
  const attemptedByType = runtime?.performanceVersion === PERFORMANCE_QUALIFICATION_VERSION
    ? runtime.attemptedByType
    : {};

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
    performanceVersion: PERFORMANCE_QUALIFICATION_VERSION,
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

async function getSourceIndexStates(
  db: SupabaseClient,
  links: string[],
): Promise<Map<string, IndexedSourceState>> {
  // Match on status ID so an alias cannot hide a known deletion or protected author.
  const ids = [...new Set(links.flatMap((url) => {
    const link = parsePerformancePostLink(url);
    return link ? [link.id] : [];
  }))];
  const indexedStates = new Map<string, IndexedSourceState>();

  for (let start = 0; start < ids.length; start += 40) {
    const { data, error } = await db
      .from("posts")
      .select("external_id, canonical_url, deletion_state, profiles!posts_author_profile_id_fkey(is_protected, deletion_state), platforms!inner(slug)")
      .eq("platforms.slug", "x")
      .in("external_id", ids.slice(start, start + 40));
    if (error) throw new Error("Could not verify briefing sources against indexed posts.");
    for (const row of data ?? []) {
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      indexedStates.set(row.external_id, {
        canonicalUrl: row.canonical_url,
        active: row.deletion_state === "active" &&
          profile?.deletion_state === "active" && profile.is_protected === false,
      });
    }
  }

  return indexedStates;
}

async function loadEligibleBriefingRows(db: SupabaseClient, userId?: string | null) {
  const { data, error } = await db
    .from("intelligence_briefings")
    .select(
      "id, user_id, briefing_type, topic_slug, title, executive_summary, structured_findings, supporting_sources, confidence_note, generated_at"
    )
    .eq("is_active", true)
    .eq("structured_findings->>evidenceStatus", "grounded")
    .eq("structured_findings->>performanceVersion", String(PERFORMANCE_QUALIFICATION_VERSION))
    .gte("generated_at", new Date(Date.now() - BRIEFING_MAX_AGE_MS).toISOString())
    .or(userId ? `user_id.is.null,user_id.eq.${userId}` : "user_id.is.null")
    .order("generated_at", { ascending: false })
    .limit(24);
  if (error) throw new Error("Could not read current intelligence briefings.");

  const linksById = new Map<string, BriefingEvidenceLinks & {
    spotlight: ReturnType<typeof contentSpotlight>;
  }>();
  for (const row of data ?? []) {
    const sources = Array.isArray(row.supporting_sources) ? row.supporting_sources : [];
    const authorByUrl = new Map<string, string>();
    const comparators: string[] = [];
    for (const source of sources) {
      if (typeof source?.canonicalUrl !== "string" || typeof source?.authorUsername !== "string") continue;
      const proof = source.performanceQualification;
      if (isPerformanceQualification(proof) && isPerformanceProofForPost({
        ...source,
        qualification: proof,
        observedAt: source.metricsObservedAt,
      })) {
        authorByUrl.set(source.canonicalUrl, source.authorUsername.toLowerCase());
        comparators.push(...(proof.comparator?.sourceUrls ?? []));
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
    const sourceUrls = [...authorByUrl.keys()];
    const spotlight = row.structured_findings?.evidenceMode === "single_example";
    const spotlightSource = sourceUrls.length === 1 ? sourceUrls[0] : undefined;
    const idea = spotlight && row.briefing_type === "content_opportunities" && spotlightSource &&
      Array.isArray(row.structured_findings?.contentOpportunities) &&
      row.structured_findings.contentOpportunities.length === 1
      ? contentSpotlight(row.structured_findings.contentOpportunities, spotlightSource)
      : null;
    const supportsSummary = spotlight
      ? idea !== null && idea.proposedTopic === row.executive_summary && idea.proposedTopic === row.title
      : authors.size >= MINIMUM_BRIEFING_AUTHORS && citedSummary;
    if (authorByUrl.size === sources.length && supportsSummary) {
      linksById.set(row.id, { sources: sourceUrls, comparators, spotlight: idea });
    }
  }

  const links = [...linksById.values()].flatMap((item) => [...item.sources, ...item.comparators]);
  const indexedStates = await getSourceIndexStates(db, links);
  return (data ?? []).flatMap((row) => {
    const evidence = linksById.get(row.id);
    if (!evidence || !evidenceIsAvailable(evidence, indexedStates)) return [];
    if (!evidence.spotlight) return [row];

    return [{
      ...row,
      structured_findings: {
        evidenceMode: "single_example",
        evidenceStatus: "grounded",
        performanceVersion: PERFORMANCE_QUALIFICATION_VERSION,
        contentOpportunities: [evidence.spotlight],
      },
      confidence_note: SPOTLIGHT_CONFIDENCE_NOTE,
    }];
  });
}

function wordBoundedExcerpt(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const boundary = text.slice(0, maxLength + 1).search(/\s+\S*$/u);
  return boundary > 0 ? text.slice(0, boundary) : "";
}

async function getIndexedStandouts(): Promise<IntelligenceBriefingRecord[]> {
  const now = Date.now();
  const examples = await loadRecentlyQualifiedArchive({
    global: true,
    windowStart: new Date(now - 21 * 86_400_000).toISOString(),
    now,
  });
  const standouts: IntelligenceBriefingRecord[] = [];
  const authors = new Set<string>();
  for (const { candidate, proof } of examples) {
    const author = candidate.authorUsername.toLowerCase();
    if (authors.has(author)) continue;

    const text = candidate.text.trim();
    const excerpt = wordBoundedExcerpt(text, 220);
    if (!excerpt) continue;
    const firstLine = text.split(/\r?\n/u, 1)[0] ?? "";
    const firstSentence = firstLine.match(/^.*?[.!?](?=\s|$)/u)?.[0] ?? firstLine;
    const title = wordBoundedExcerpt(firstSentence.trimEnd(), 95);
    authors.add(author);
    standouts.push({
      id: `indexed-standout-${candidate.externalId}`,
      briefing_type: "recurring_hooks",
      topic_slug: null,
      title: title || `Standout post by @${candidate.authorUsername}`,
      executive_summary: excerpt,
      structured_findings: {
        evidenceMode: "indexed_standout",
        performanceVersion: PERFORMANCE_QUALIFICATION_VERSION,
      },
      supporting_sources: [{
        authorUsername: candidate.authorUsername,
        canonicalUrl: candidate.canonicalUrl,
        excerpt,
        impressions: candidate.impressions,
        likes: candidate.likes,
        reposts: candidate.reposts,
        publishedAt: candidate.publishedAt,
        metricsObservedAt: proof.observedAt,
        citationUrl: candidate.citationUrl,
        performanceQualification: proof,
      }],
      confidence_note: "One example of strong performance.",
      generated_at: proof.observedAt,
    });
    if (standouts.length === 3) break;
  }
  return standouts;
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
  if (!rows.length) {
    return getIndexedStandouts().catch(() => {
      console.error("Could not read recent indexed homepage examples.");
      return [];
    });
  }

  const latestByType = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.user_id ?? "public"}:${row.briefing_type}`;
    const current = latestByType.get(key);
    if (!current || (
      current.structured_findings?.evidenceMode === "single_example" &&
      row.structured_findings?.evidenceMode !== "single_example"
    )) latestByType.set(key, row);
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
