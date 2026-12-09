import "server-only";
import crypto from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";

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
 * Schedules bounded, demand-prioritized discovery + metric refresh jobs:
 * - Prioritizes `user_search_gap` topics driven by real user research demand first
 * - Skips queries still within active `query_dedupe_ledger` cooldown to eliminate duplicate search burn
 * - Caps default batch size to 2 queries (8 results each) and refreshes up to 6 fresh posts every 6h
 */
export async function scheduleAutonomousDiscoveryCycle(): Promise<{
  enqueuedDiscoveryJobs: number;
  enqueuedRefreshJobs: number;
  skippedCooldownQueries: number;
}> {
  await assertCollectionAllowed();
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required.");

  await ensureSeededDiscoveryQueries();

  const { data: policyRow } = await db
    .from("system_settings")
    .select("value")
    .eq("key", "collection_policy")
    .maybeSingle();

  const policy = (policyRow?.value as Record<string, number> | undefined) ?? {};
  const maxJobs = Math.max(1, Math.min(policy.max_jobs_per_cron ?? 2, 10));
  const maxResultsPerSearch = Math.max(5, Math.min(policy.max_results_per_search ?? 8, 12));
  const nowIso = new Date().toISOString();

  // 1. Prioritize demand-driven queries (`user_search_gap`), then highest-yield core queries, then 1 exploration slot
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
  const sixHourBucket = Math.floor(Date.now() / (6 * 3_600_000));

  for (const dq of selected) {
    const dedupeKey = `discovery:${dq.id}:${sixHourBucket}`;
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

  // Schedule bounded metric refresh (max 6 fresh posts every 6 hours) to preserve velocity signals without burning credits
  const freshCutoff = new Date(
    Date.now() - (policy.fresh_refresh_minutes ?? 360) * 60_000
  ).toISOString();
  const recentWindow = new Date(Date.now() - 48 * 3_600_000).toISOString();

  const { data: freshPosts } = await db
    .from("posts")
    .select("external_id")
    .eq("deletion_state", "active")
    .gte("published_at", recentWindow)
    .lt("latest_metrics_observed_at", freshCutoff)
    .order("latest_engagement", { ascending: false, nullsFirst: false })
    .limit(6);

  let enqueuedRefreshJobs = 0;
  if (freshPosts && freshPosts.length > 0) {
    const ids = freshPosts.map((p) => String(p.external_id));
    const dedupeKey = `refresh:fresh:${sixHourBucket}`;
    const { error } = await db.from("jobs").insert({
      job_type: "batch_metrics_refresh",
      dedupe_key: dedupeKey,
      priority: 50,
      payload: { external_post_ids: ids },
    });
    if (!error) enqueuedRefreshJobs += 1;
  }

  return { enqueuedDiscoveryJobs, enqueuedRefreshJobs, skippedCooldownQueries };
}
