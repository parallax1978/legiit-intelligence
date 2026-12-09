import "server-only";
import crypto from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";
import { getIntelligencePolicy } from "@/lib/config/intelligence-policy";

/**
 * Generates diverse English discovery query variants for seeded topics
 * executed via xAI Grok's native `x_search` tool.
 */
export function buildTopicDiscoveryQueries(topic: {
  slug: string;
  name: string;
}): Array<{ queryText: string; isExploration: boolean }> {
  const stopWords = new Set(["and", "for", "the", "of", "in", "to", "with"]);
  const coreTerm = topic.name
    .replace(/&/g, " ")
    .replace(/[^A-Za-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w.toLowerCase()))
    .slice(0, 3)
    .join(" ");

  return [
    {
      queryText: coreTerm,
      isExploration: false,
    },
    {
      queryText: `${coreTerm} framework playbook case study lessons`,
      isExploration: true,
    },
  ];
}

export async function ensureSeededDiscoveryQueries(): Promise<number> {
  const db = createServiceRoleClient();
  if (!db) return 0;

  const { data: platform } = await db
    .from("platforms")
    .select("id")
    .eq("slug", "x")
    .single();
  if (!platform) return 0;

  const { data: topics } = await db
    .from("topics")
    .select("id, slug, name")
    .eq("active", true)
    .limit(100);

  if (!topics || topics.length === 0) return 0;

  let inserted = 0;
  for (const topic of topics) {
    const variants = buildTopicDiscoveryQueries({
      slug: String(topic.slug),
      name: String(topic.name),
    });
    for (const v of variants) {
      const { error } = await db.from("discovery_queries").upsert(
        {
          platform_id: platform.id,
          topic_id: topic.id,
          query_text: v.queryText,
          query_variant_type: v.isExploration ? "exploration" : "topic_seed",
          status: "active",
          is_exploration_slot: v.isExploration,
        },
        { onConflict: "platform_id,query_text", ignoreDuplicates: true }
      );
      if (!error) inserted += 1;
    }
  }
  return inserted;
}

export function normalizeQueryForDedupe(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashNormalizedQuery(query: string): string {
  return crypto.createHash("sha256").update(normalizeQueryForDedupe(query)).digest("hex");
}

/**
 * Schedules demand-prioritized discovery + metric refresh jobs governed dynamically
 * by the owner's `/admin` Intelligence & Collection Controls (`intelligence_policy`):
 * - Honors `discoveryIntervalHours` (skips at $0 cost between configured windows unless forced)
 * - Prioritizes `user_search_gap` topics driven by real user research demand first
 * - Skips queries still within active `query_dedupe_ledger` cooldown
 * - Honors `maxJobsPerCron`, `maxResultsPerSearch`, `freshRefreshMinutes`, and `maxFreshPostsPerRefresh`
 */
export async function scheduleAutonomousDiscoveryCycle(options?: {
  force?: boolean;
}): Promise<{
  enqueuedDiscoveryJobs: number;
  enqueuedRefreshJobs: number;
  skippedCooldownQueries: number;
  skippedInterval?: boolean;
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  const policy = await getIntelligencePolicy();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!options?.force) {
    const { data: stateRow } = await db
      .from("system_settings")
      .select("value")
      .eq("key", "discovery_runtime_state")
      .maybeSingle();

    const lastScheduledAt = (stateRow?.value as { last_scheduled_at?: string } | null)
      ?.last_scheduled_at;
    if (lastScheduledAt) {
      const intervalMs = Math.max(1, policy.discoveryIntervalHours) * 3_600_000 - 5 * 60_000;
      if (nowMs - new Date(lastScheduledAt).getTime() < intervalMs) {
        return {
          enqueuedDiscoveryJobs: 0,
          enqueuedRefreshJobs: 0,
          skippedCooldownQueries: 0,
          skippedInterval: true,
        };
      }
    }
  }

  await ensureSeededDiscoveryQueries();

  const maxJobs = policy.maxJobsPerCron;
  const maxResultsPerSearch = policy.maxResultsPerSearch;

  // 1. Prioritize demand-driven queries (`user_search_gap`), then highest-yield core queries, then exploration slots
  const [{ data: demandQueries }, { data: exploitQueries }, { data: exploreQueries }, { data: activeCooldowns }] =
    await Promise.all([
      db
        .from("discovery_queries")
        .select("id, topic_id, query_text, last_cursor, newest_external_id, query_variant_type")
        .eq("status", "active")
        .eq("query_variant_type", "user_search_gap")
        .lte("next_run_at", nowIso)
        .order("last_run_at", { ascending: true, nullsFirst: true })
        .limit(maxJobs),
      db
        .from("discovery_queries")
        .select("id, topic_id, query_text, last_cursor, newest_external_id, query_variant_type")
        .eq("status", "active")
        .eq("is_exploration_slot", false)
        .neq("query_variant_type", "user_search_gap")
        .lte("next_run_at", nowIso)
        .order("yield_score", { ascending: false })
        .order("last_run_at", { ascending: true, nullsFirst: true })
        .limit(maxJobs * 2),
      db
        .from("discovery_queries")
        .select("id, topic_id, query_text, last_cursor, newest_external_id, query_variant_type")
        .eq("status", "active")
        .eq("is_exploration_slot", true)
        .lte("next_run_at", nowIso)
        .order("last_run_at", { ascending: true, nullsFirst: true })
        .limit(Math.max(1, maxJobs)),
      db
        .from("query_dedupe_ledger")
        .select("query_hash")
        .gt("cooldown_until", nowIso),
    ]);

  const cooldownHashes = new Set((activeCooldowns ?? []).map((r) => String(r.query_hash)));

  const candidatePool = [
    ...(demandQueries ?? []),
    ...(exploitQueries ?? []),
    ...(exploreQueries ?? []),
  ];

  const selected: typeof candidatePool = [];
  const seenIds = new Set<string>();
  let skippedCooldownQueries = 0;

  for (const dq of candidatePool) {
    if (selected.length >= maxJobs) break;
    const id = String(dq.id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const qHash = hashNormalizedQuery(String(dq.query_text));
    if (cooldownHashes.has(qHash)) {
      skippedCooldownQueries += 1;
      continue;
    }
    selected.push(dq);
  }

  let enqueuedDiscoveryJobs = 0;
  const intervalBucket = Math.floor(
    nowMs / (Math.max(1, policy.discoveryIntervalHours) * 3_600_000)
  );

  for (const dq of selected) {
    const dedupeKey = options?.force
      ? `discovery:${dq.id}:manual:${Math.floor(nowMs / 60_000)}`
      : `discovery:${dq.id}:${intervalBucket}`;
    const { error } = await db.from("jobs").insert({
      job_type: "discovery_search",
      dedupe_key: dedupeKey,
      priority: dq.query_variant_type === "user_search_gap" ? 75 : 60,
      payload: {
        discovery_query_id: dq.id,
        topic_id: dq.topic_id,
        query_text: dq.query_text,
        since_id: dq.newest_external_id,
        max_results: maxResultsPerSearch,
      },
    });
    if (!error) enqueuedDiscoveryJobs += 1;
  }

  // Schedule bounded metric refresh per owner's configured freshRefreshMinutes & maxFreshPostsPerRefresh
  let enqueuedRefreshJobs = 0;
  if (policy.maxFreshPostsPerRefresh > 0) {
    const freshCutoff = new Date(nowMs - policy.freshRefreshMinutes * 60_000).toISOString();
    const recentWindow = new Date(nowMs - 48 * 3_600_000).toISOString();

    const { data: freshPosts } = await db
      .from("posts")
      .select("external_id")
      .eq("deletion_state", "active")
      .gte("published_at", recentWindow)
      .lt("latest_metrics_observed_at", freshCutoff)
      .order("latest_engagement", { ascending: false, nullsFirst: false })
      .limit(policy.maxFreshPostsPerRefresh);

    if (freshPosts && freshPosts.length > 0) {
      const ids = freshPosts.map((p) => String(p.external_id));
      const dedupeKey = `refresh:fresh:${intervalBucket}`;
      const { error } = await db.from("jobs").insert({
        job_type: "batch_metrics_refresh",
        dedupe_key: dedupeKey,
        priority: 50,
        payload: { external_post_ids: ids },
      });
      if (!error) enqueuedRefreshJobs += 1;
    }
  }

  await db.from("system_settings").upsert({
    key: "discovery_runtime_state",
    value: {
      last_scheduled_at: nowIso,
      enqueued_discovery_jobs: enqueuedDiscoveryJobs,
      enqueued_refresh_jobs: enqueuedRefreshJobs,
    },
    updated_at: nowIso,
  });

  return { enqueuedDiscoveryJobs, enqueuedRefreshJobs, skippedCooldownQueries };
}
