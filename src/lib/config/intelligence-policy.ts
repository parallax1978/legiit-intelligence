import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const IntelligencePolicySchema = z.object({
  // Background Research Frequency
  agentRefreshHours: z.number().int().min(1).max(24).default(6),
  discoveryIntervalHours: z.number().int().min(1).max(24).default(6),
  discoveryCooldownHours: z.number().int().min(1).max(72).default(6),
  freshRefreshMinutes: z.number().int().min(30).max(1440).default(360),

  // Research Depth
  initialSearchQueries: z.number().int().min(1).max(3).default(1),
  maxSearchTurns: z.number().int().min(1).max(2).default(1),
  enableAdaptiveRefinement: z.boolean().default(true),

  // Source Requirements & Caching
  minVerifiedSources: z.number().int().min(3).max(12).default(5),
  dbSufficiencyMinSources: z.number().int().min(0).max(15).default(5),
  dbFreshnessHours: z.number().int().min(6).max(336).default(72),
  semanticCacheTtlHours: z.number().int().min(0).max(48).default(6),

  // Collection Volume & Database Growth
  maxJobsPerCron: z.number().int().min(1).max(15).default(2),
  maxResultsPerSearch: z.number().int().min(5).max(12).default(8),
  autoTimelineAuthorsPerDiscovery: z.number().int().min(0).max(5).default(0),
  maxFreshPostsPerRefresh: z.number().int().min(0).max(24).default(6),
});

export type IntelligencePolicy = z.infer<typeof IntelligencePolicySchema>;

export const DEFAULT_INTELLIGENCE_POLICY: IntelligencePolicy = IntelligencePolicySchema.parse({});

export const INTELLIGENCE_POLICY_PRESETS: Record<
  "balanced" | "deep_intelligence" | "rapid_growth",
  { label: string; summary: string; policy: IntelligencePolicy }
> = {
  balanced: {
    label: "Balanced Efficiency (Default)",
    summary:
      "Eliminates duplicate work via caching and DB reuse while keeping briefings updated every 6h and automatically refining thin searches.",
    policy: DEFAULT_INTELLIGENCE_POLICY,
  },
  deep_intelligence: {
    label: "Deep Intelligence",
    summary:
      "Runs 2 upfront search angles per query, requires 8 verified sources, refreshes briefings every 3h, and always checks live X when DB has fewer than 8 fresh matches.",
    policy: {
      agentRefreshHours: 3,
      discoveryIntervalHours: 4,
      discoveryCooldownHours: 4,
      freshRefreshMinutes: 180,
      initialSearchQueries: 2,
      maxSearchTurns: 1,
      enableAdaptiveRefinement: true,
      minVerifiedSources: 8,
      dbSufficiencyMinSources: 8,
      dbFreshnessHours: 48,
      semanticCacheTtlHours: 4,
      maxJobsPerCron: 4,
      maxResultsPerSearch: 10,
      autoTimelineAuthorsPerDiscovery: 1,
      maxFreshPostsPerRefresh: 10,
    },
  },
  rapid_growth: {
    label: "Aggressive Database Growth",
    summary:
      "Prioritizes rapid post & creator discovery every 2h, fetches 12 posts per search, expands newly discovered creator timelines, and refreshes live metrics frequently.",
    policy: {
      agentRefreshHours: 2,
      discoveryIntervalHours: 2,
      discoveryCooldownHours: 3,
      freshRefreshMinutes: 120,
      initialSearchQueries: 2,
      maxSearchTurns: 1,
      enableAdaptiveRefinement: true,
      minVerifiedSources: 8,
      dbSufficiencyMinSources: 0,
      dbFreshnessHours: 24,
      semanticCacheTtlHours: 2,
      maxJobsPerCron: 6,
      maxResultsPerSearch: 12,
      autoTimelineAuthorsPerDiscovery: 2,
      maxFreshPostsPerRefresh: 12,
    },
  },
};

export async function getIntelligencePolicy(): Promise<IntelligencePolicy> {
  const db = createServiceRoleClient();
  if (!db) return DEFAULT_INTELLIGENCE_POLICY;

  try {
    const { data } = await db
      .from("system_settings")
      .select("key, value")
      .in("key", ["intelligence_policy", "collection_policy"]);

    const byKey = new Map(
      (data ?? []).map((r) => [String(r.key), (r.value ?? {}) as Record<string, unknown>])
    );

    const ip = byKey.get("intelligence_policy") ?? {};
    const cp = byKey.get("collection_policy") ?? {};

    const merged = {
      agentRefreshHours: ip.agentRefreshHours ?? DEFAULT_INTELLIGENCE_POLICY.agentRefreshHours,
      discoveryIntervalHours:
        ip.discoveryIntervalHours ?? DEFAULT_INTELLIGENCE_POLICY.discoveryIntervalHours,
      discoveryCooldownHours:
        ip.discoveryCooldownHours ?? DEFAULT_INTELLIGENCE_POLICY.discoveryCooldownHours,
      freshRefreshMinutes:
        ip.freshRefreshMinutes ??
        cp.fresh_refresh_minutes ??
        DEFAULT_INTELLIGENCE_POLICY.freshRefreshMinutes,
      initialSearchQueries:
        ip.initialSearchQueries ?? DEFAULT_INTELLIGENCE_POLICY.initialSearchQueries,
      maxSearchTurns: ip.maxSearchTurns ?? DEFAULT_INTELLIGENCE_POLICY.maxSearchTurns,
      enableAdaptiveRefinement:
        ip.enableAdaptiveRefinement ?? DEFAULT_INTELLIGENCE_POLICY.enableAdaptiveRefinement,
      minVerifiedSources:
        ip.minVerifiedSources ?? DEFAULT_INTELLIGENCE_POLICY.minVerifiedSources,
      dbSufficiencyMinSources:
        ip.dbSufficiencyMinSources ?? DEFAULT_INTELLIGENCE_POLICY.dbSufficiencyMinSources,
      dbFreshnessHours: ip.dbFreshnessHours ?? DEFAULT_INTELLIGENCE_POLICY.dbFreshnessHours,
      semanticCacheTtlHours:
        ip.semanticCacheTtlHours ?? DEFAULT_INTELLIGENCE_POLICY.semanticCacheTtlHours,
      maxJobsPerCron:
        ip.maxJobsPerCron ?? cp.max_jobs_per_cron ?? DEFAULT_INTELLIGENCE_POLICY.maxJobsPerCron,
      maxResultsPerSearch:
        ip.maxResultsPerSearch ??
        cp.max_results_per_search ??
        DEFAULT_INTELLIGENCE_POLICY.maxResultsPerSearch,
      autoTimelineAuthorsPerDiscovery:
        ip.autoTimelineAuthorsPerDiscovery ??
        DEFAULT_INTELLIGENCE_POLICY.autoTimelineAuthorsPerDiscovery,
      maxFreshPostsPerRefresh:
        ip.maxFreshPostsPerRefresh ?? DEFAULT_INTELLIGENCE_POLICY.maxFreshPostsPerRefresh,
    };

    const parsed = IntelligencePolicySchema.safeParse(merged);
    return parsed.success ? parsed.data : DEFAULT_INTELLIGENCE_POLICY;
  } catch {
    return DEFAULT_INTELLIGENCE_POLICY;
  }
}
