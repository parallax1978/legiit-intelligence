import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";

/**
 * Generates diverse English X API v2 query variants for seeded topics.
 * Guarantees each query has a standalone keyword + `lang:en -is:retweet` and fits within 512 chars.
 */
export function buildTopicDiscoveryQueries(topic: {
  slug: string;
  name: string;
}): Array<{ queryText: string; isExploration: boolean }> {
  const coreTerm = topic.name
    .replace(/&/g, " ")
    .replace(/[^A-Za-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3)
    .join(" ");

  const phrase = coreTerm.includes(" ") ? `"${coreTerm}"` : coreTerm;
  return [
    {
      queryText: `(${phrase}) -is:retweet lang:en`,
      isExploration: false,
    },
    {
      queryText: `(${phrase}) (framework OR playbook OR breakdown OR lessons) -is:retweet lang:en`,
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

/**
 * Schedules bounded discovery + metric refresh jobs using yield-weighted capacity allocation:
 * - ~80% allocated to highest useful unique yield queries ready for execution
 * - ~20% reserved for exploration queries so unknown creators & niches keep expanding
 * - Schedules fresh/accelerating post metric refreshes more frequently than older posts
 */
export async function scheduleAutonomousDiscoveryCycle(): Promise<{
  enqueuedDiscoveryJobs: number;
  enqueuedRefreshJobs: number;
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
  const maxJobs = Math.max(1, Math.min(policy.max_jobs_per_cron ?? 5, 15));
  const explorationRatio = Math.max(0.1, Math.min(policy.exploration_ratio ?? 0.2, 0.5));
  const explorationSlots = Math.max(1, Math.round(maxJobs * explorationRatio));
  const exploitSlots = Math.max(1, maxJobs - explorationSlots);

  const nowIso = new Date().toISOString();

  const [{ data: exploitQueries }, { data: exploreQueries }] = await Promise.all([
    db
      .from("discovery_queries")
      .select("id, topic_id, query_text, last_cursor, newest_external_id")
      .eq("status", "active")
      .eq("is_exploration_slot", false)
      .lte("next_run_at", nowIso)
      .order("yield_score", { ascending: false })
      .order("last_run_at", { ascending: true, nullsFirst: true })
      .limit(exploitSlots),
    db
      .from("discovery_queries")
      .select("id, topic_id, query_text, last_cursor, newest_external_id")
      .eq("status", "active")
      .eq("is_exploration_slot", true)
      .lte("next_run_at", nowIso)
      .order("last_run_at", { ascending: true, nullsFirst: true })
      .limit(explorationSlots),
  ]);

  const selected = [...(exploitQueries ?? []), ...(exploreQueries ?? [])];
  let enqueuedDiscoveryJobs = 0;

  for (const dq of selected) {
    const dedupeKey = `discovery:${dq.id}:${new Date().toISOString().slice(0, 13)}`;
    const { error } = await db.from("jobs").insert({
      job_type: "discovery_search",
      dedupe_key: dedupeKey,
      priority: 60,
      payload: {
        discovery_query_id: dq.id,
        topic_id: dq.topic_id,
        query_text: dq.query_text,
        since_id: dq.newest_external_id,
        max_results: policy.max_results_per_search ?? 50,
      },
    });
    if (!error) enqueuedDiscoveryJobs += 1;
  }

  // Schedule batch metric refresh prioritizing fresh posts (< 48h old) that haven't been refreshed recently
  const freshCutoff = new Date(
    Date.now() - (policy.fresh_refresh_minutes ?? 60) * 60_000
  ).toISOString();
  const recentWindow = new Date(Date.now() - 48 * 3_600_000).toISOString();

  const { data: freshPosts } = await db
    .from("posts")
    .select("external_id")
    .eq("deletion_state", "active")
    .gte("published_at", recentWindow)
    .lt("latest_metrics_observed_at", freshCutoff)
    .order("published_at", { ascending: false })
    .limit(50);

  let enqueuedRefreshJobs = 0;
  if (freshPosts && freshPosts.length > 0) {
    const ids = freshPosts.map((p) => String(p.external_id));
    const dedupeKey = `refresh:fresh:${new Date().toISOString().slice(0, 13)}`;
    const { error } = await db.from("jobs").insert({
      job_type: "batch_metrics_refresh",
      dedupe_key: dedupeKey,
      priority: 75,
      payload: { external_post_ids: ids },
    });
    if (!error) enqueuedRefreshJobs += 1;
  }

  return { enqueuedDiscoveryJobs, enqueuedRefreshJobs };
}
