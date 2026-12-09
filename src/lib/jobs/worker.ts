import "server-only";
import crypto from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { ProviderError, type NormalizedPost, type NormalizedProfile } from "@/lib/providers/types";
import {
  CollectionGateBlockedError,
  assertCollectionAllowed,
  ingestNormalizedBatch,
  recordProviderUsage,
  refreshExistingPostMetrics,
  refreshTopicCounts,
  type IngestionBatchSummary,
} from "@/lib/ingestion/pipeline";
import { classifyPostTopicsWithGrok } from "@/lib/ai/client";
import { sendOpsAnomalyEmail, sendSavedSearchDigestEmail } from "@/lib/email/mailer";
import { executePostSearch } from "@/lib/search/filters";
import { getIntelligencePolicy } from "@/lib/config/intelligence-policy";
import { filterRelevantDiscoveryPosts, sanitizeXSearchQuery } from "@/lib/intelligence/engine";
import { qualifyExceptionalPerformance } from "@/lib/intelligence/performance";
import { claimLiveSearchQuery, completeLiveSearchQuery } from "@/lib/discovery/query-claim";

interface LeasedJob {
  id: string;
  job_type: string;
  created_by?: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

function computeJitteredBackoffSeconds(attempt: number, retryAfter?: number | null): number {
  if (retryAfter && retryAfter > 0) {
    return retryAfter + Math.floor(Math.random() * 15);
  }
  const base = Math.min(3600, Math.pow(2, attempt) * 30);
  const jitter = Math.floor(Math.random() * 25);
  return base + jitter;
}

export interface WorkerBatchResult {
  workerId: string;
  leased: number;
  completed: number;
  retried: number;
  deadLettered: number;
  haltedReason: string | null;
}

export async function runBoundedWorkerBatch(maxJobs = 5): Promise<WorkerBatchResult> {
  const workerId = `worker-${crypto.randomBytes(4).toString("hex")}`;
  const db = createServiceRoleClient();
  if (!db) {
    return {
      workerId,
      leased: 0,
      completed: 0,
      retried: 0,
      deadLettered: 0,
      haltedReason: "Supabase service client not configured.",
    };
  }

  // Check emergency stop immediately before leasing any job
  const { data: stopRow } = await db
    .from("system_settings")
    .select("value")
    .eq("key", "emergency_stop")
    .maybeSingle();

  if ((stopRow?.value as { enabled?: boolean } | null)?.enabled) {
    return {
      workerId,
      leased: 0,
      completed: 0,
      retried: 0,
      deadLettered: 0,
      haltedReason: "Emergency Stop active.",
    };
  }

  const { data: leasedRows, error: leaseErr } = await db.rpc("lease_next_jobs", {
    p_worker_id: workerId,
    p_limit: Math.max(1, Math.min(maxJobs, 10)),
    p_lease_seconds: 240,
  });

  if (leaseErr || !leasedRows || !Array.isArray(leasedRows)) {
    return {
      workerId,
      leased: 0,
      completed: 0,
      retried: 0,
      deadLettered: 0,
      haltedReason: leaseErr?.message ?? null,
    };
  }

  let completed = 0;
  let retried = 0;
  let deadLettered = 0;
  let haltedReason: string | null = null;

  for (const job of leasedRows as LeasedJob[]) {
    try {
      const result = await executeSingleJob(job);
      await db
        .from("jobs")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          leased_by: null,
          lease_expires_at: null,
          result,
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id);
      completed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown job failure";
      const isGateBlocked = err instanceof CollectionGateBlockedError;
      const isCreditsExhausted =
        err instanceof ProviderError && err.code === "CREDITS_EXHAUSTED";
      const isRetryable =
        err instanceof ProviderError ? err.retryable : !isGateBlocked;

      if (isCreditsExhausted) {
        // Trigger safety pause and notify admin
        await db.from("audit_events").insert({
          actor_type: "system",
          action: "xai_credits_exhausted_halt",
          target_type: "job",
          target_id: job.id,
          metadata: { error: message },
        });
        await sendOpsAnomalyEmail({
          subject: "Legiit Intelligence: xAI Grok API Credit Balance Exhausted",
          summary: message,
        });
        haltedReason = message;
      }

      if (!isRetryable || job.attempts >= job.max_attempts) {
        await db
          .from("jobs")
          .update({
            status: "dead_letter",
            leased_by: null,
            lease_expires_at: null,
            last_error: message,
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id);
        deadLettered += 1;
      } else {
        const retryAfter =
          err instanceof ProviderError ? err.rateLimit?.retryAfterSeconds : null;
        const delaySec = computeJitteredBackoffSeconds(job.attempts, retryAfter);
        await db
          .from("jobs")
          .update({
            status: "pending",
            leased_by: null,
            lease_expires_at: null,
            run_after: new Date(Date.now() + delaySec * 1000).toISOString(),
            last_error: message,
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id);
        retried += 1;
      }

      if (isCreditsExhausted || isGateBlocked) {
        haltedReason = message;
        break;
      }
    }
  }

  return {
    workerId,
    leased: leasedRows.length,
    completed,
    retried,
    deadLettered,
    haltedReason,
  };
}

async function qualifyDiscoveryPosts(params: {
  query: string;
  posts: NormalizedPost[];
  profiles: NormalizedProfile[];
  jobId: string;
  agentType: string;
  audience: "any" | "smaller";
  maxAuthorLookups?: number;
}) {
  const relevant = await filterRelevantDiscoveryPosts({
    query: params.query,
    posts: params.posts,
    profiles: params.profiles,
    jobId: params.jobId,
  });
  const result = await qualifyExceptionalPerformance(relevant, {
    audience: params.audience,
    maxAuthorLookups: params.maxAuthorLookups,
  });
  await Promise.all(result.usage.map((usage) => recordProviderUsage(usage, {
    jobId: params.jobId,
    agentType: params.agentType,
  })));

  const qualifiedById = new Map(result.qualified.map((source) => [
    source.externalId,
    source.performanceQualification,
  ]));
  const posts = params.posts.flatMap((post) => {
    const performanceQualification = qualifiedById.get(post.externalId);
    return performanceQualification
      ? [{ ...post, provenance: { ...post.provenance, performanceQualification } }]
      : [];
  });

  return {
    posts,
    relevantCount: relevant.length,
    qualificationCostUsd: result.usage.reduce((total, item) =>
      total + (item.actualCostUsd ?? item.estimatedCostUsd), 0),
  };
}

async function runDiscoverySearch(
  db: NonNullable<ReturnType<typeof createServiceRoleClient>>,
  params: {
    query: string;
    jobId: string;
    agentType: string;
    maxResults: number;
    maxTurns: number;
    cooldownHours: number;
    audience: "any" | "smaller";
    topicId?: string | null;
    sinceId?: string;
  }
) {
  const query = sanitizeXSearchQuery(params.query);
  if (!query) return null;

  const provider = getSocialDataProvider("x");
  const claim = await claimLiveSearchQuery(db, query);
  if (!claim) return null;

  const usageOptions = { jobId: params.jobId, agentType: params.agentType };
  const startedAt = Date.now();
  const search = await provider.searchPosts(query, {
    maxResults: params.maxResults,
    sinceId: params.sinceId,
    maxTurns: params.maxTurns,
    timeoutMs: 18_000,
    performanceGoal: params.audience === "smaller" ? "smaller_creators" : "discover",
  }).catch(async (error: unknown) => {
    await recordProviderUsage(
      {
        provider: "xai_grok",
        endpoint: "/v1/responses#x_search",
        operation: "xai_search_posts",
        requestCount: 1,
        recordsReturned: 0,
        httpStatus: error instanceof ProviderError ? error.status : 502,
        latencyMs: Date.now() - startedAt,
        rateLimit: error instanceof ProviderError && error.rateLimit
          ? error.rateLimit
          : { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
        estimatedCostUsd: 0,
      },
      usageOptions
    );
    throw error;
  });

  let ingested: IngestionBatchSummary = {
    profilesUpserted: 0,
    postsSeen: 0,
    uniqueNewPosts: 0,
    duplicatePostsUpdated: 0,
    snapshotsInserted: 0,
    scoresRecomputed: 0,
    discoveredAuthorExternalIds: [],
  };
  const usageId = await recordProviderUsage(search.usage, usageOptions);
  let matchedCount = 0;
  let qualifiedCount = 0;
  let qualificationCostUsd = 0;
  try {
    const qualified = await qualifyDiscoveryPosts({
      query,
      posts: search.posts,
      profiles: search.profiles,
      jobId: params.jobId,
      agentType: params.agentType,
      audience: params.audience,
    });
    matchedCount = qualified.relevantCount;
    qualifiedCount = qualified.posts.length;
    qualificationCostUsd = qualified.qualificationCostUsd;
    if (qualifiedCount > 0) {
      const authorIds = new Set(qualified.posts.map((post) => post.authorExternalId));
      ingested = await ingestNormalizedBatch({
        profiles: search.profiles.filter((profile) => authorIds.has(profile.externalId)),
        posts: qualified.posts,
        defaultTopicId: params.topicId,
      });
      if (usageId) {
        const { error } = await db.from("provider_usage").update({
          unique_records_ingested: ingested.uniqueNewPosts,
          duplicate_records_skipped: ingested.duplicatePostsUpdated,
        }).eq("id", usageId);
        if (error) console.error("Could not update discovery usage counts.", error.message);
      }
    }
  } finally {
    await completeLiveSearchQuery(db, claim, {
      postsFetched: search.posts.length,
      uniqueIngested: ingested.uniqueNewPosts,
      costUsd: search.usage.estimatedCostUsd + qualificationCostUsd,
      cooldownHours: ingested.uniqueNewPosts > 0
        ? params.cooldownHours
        : Math.max(params.cooldownHours, 12),
    });
  }

  return { search, ingested, matchedCount, qualifiedCount, qualificationCostUsd };
}

async function executeSingleJob(job: LeasedJob): Promise<Record<string, unknown>> {
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client missing.");

  switch (job.job_type) {
    case "discovery_search": {
      if (job.created_by) return { skipped: true, reason: "Private user query." };
      await assertCollectionAllowed();
      const policy = await getIntelligencePolicy();
      const queryText = String(job.payload.query_text ?? "").trim();
      const discoveryQueryId = job.payload.discovery_query_id as string | undefined;
      const topicId = (job.payload.topic_id as string | null) ?? null;
      const sinceId = job.payload.since_id as string | undefined;
      const maxResults = Math.max(
        5,
        Math.min(Number(job.payload.max_results ?? policy.maxResultsPerSearch), 12)
      );

      if (!queryText) return { skipped: true, reason: "Empty discovery query" };

      let audience: "any" | "smaller" = "any";
      if (discoveryQueryId) {
        const { data: definition, error } = await db
          .from("discovery_queries")
          .select("query_variant_type, status")
          .eq("id", discoveryQueryId)
          .maybeSingle();
        if (error) throw new Error("Could not verify the discovery query.");
        if (definition?.status !== "active" || definition.query_variant_type === "user_search_gap") {
          return { skipped: true, reason: "Discovery query is private or no longer active." };
        }
        if (definition.query_variant_type === "exploration") audience = "smaller";
      }

      const discovery = await runDiscoverySearch(db, {
        query: queryText,
        jobId: job.id,
        agentType: "background_discovery",
        maxResults,
        sinceId,
        maxTurns: policy.maxSearchTurns,
        cooldownHours: policy.discoveryCooldownHours,
        audience,
        topicId,
      });
      if (!discovery) return { skipped: true, reason: "query_ineligible_or_on_cooldown" };
      const { search: searchRes, ingested, matchedCount, qualifiedCount, qualificationCostUsd } = discovery;

      // Update discovery query yield & next schedule window
      if (discoveryQueryId) {
        const { data: existingDq } = await db
          .from("discovery_queries")
          .select("total_runs, total_fetched, total_unique_ingested, total_duplicates, estimated_cost_usd")
          .eq("id", discoveryQueryId)
          .maybeSingle();

        const totalRuns = Number(existingDq?.total_runs ?? 0) + 1;
        const totalFetched = Number(existingDq?.total_fetched ?? 0) + searchRes.posts.length;
        const totalUnique =
          Number(existingDq?.total_unique_ingested ?? 0) + ingested.uniqueNewPosts;
        const totalDups =
          Number(existingDq?.total_duplicates ?? 0) + ingested.duplicatePostsUpdated;
        const yieldScore = totalFetched > 0 ? Number((totalUnique / totalFetched).toFixed(4)) : 0.25;
        const dupRate = totalFetched > 0 ? Number((totalDups / totalFetched).toFixed(4)) : 0;
        const baseDelay = policy.discoveryCooldownHours;
        const nextDelayHours =
          yieldScore >= 0.6 ? baseDelay : yieldScore >= 0.3 ? baseDelay * 2 : baseDelay * 3;

        await db
          .from("discovery_queries")
          .update({
            last_cursor: searchRes.nextToken,
            newest_external_id: searchRes.newestId ?? sinceId ?? null,
            total_runs: totalRuns,
            total_fetched: totalFetched,
            total_unique_ingested: totalUnique,
            total_duplicates: totalDups,
            yield_score: yieldScore,
            duplication_rate: dupRate,
            estimated_cost_usd:
              Number(existingDq?.estimated_cost_usd ?? 0) + searchRes.usage.estimatedCostUsd + qualificationCostUsd,
            last_run_at: new Date().toISOString(),
            next_run_at: new Date(Date.now() + nextDelayHours * 3_600_000).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", discoveryQueryId);
      }

      // Optionally expand newly discovered creator timelines if configured by owner in /admin (default 0)
      if (policy.autoTimelineAuthorsPerDiscovery > 0) {
        for (const externalUserId of ingested.discoveredAuthorExternalIds.slice(
          0,
          policy.autoTimelineAuthorsPerDiscovery
        )) {
          await db.from("jobs").insert({
            job_type: "author_timeline",
            dedupe_key: `timeline:${externalUserId}:${new Date().toISOString().slice(0, 10)}`,
            priority: 45,
            payload: {
              external_user_id: externalUserId,
              max_results: policy.maxResultsPerSearch,
              query_text: queryText,
              topic_id: topicId,
              performance_audience: audience,
            },
          });
        }
      }

      return {
        fetched: searchRes.posts.length,
        matched: matchedCount,
        qualified: qualifiedCount,
        uniqueNewPosts: ingested.uniqueNewPosts,
        duplicates: ingested.duplicatePostsUpdated,
        discoveredAuthors: ingested.discoveredAuthorExternalIds.length,
        filteredNonEnglish: searchRes.filteredNonEnglishCount,
      };
    }

    case "author_timeline": {
      await assertCollectionAllowed();
      const provider = getSocialDataProvider("x");
      const externalUserId = String(job.payload.external_user_id ?? "");
      const maxResults = Number(job.payload.max_results ?? 12);
      const query = String(job.payload.query_text ?? "").trim();
      if (!externalUserId || !query) {
        return { skipped: true, reason: "Missing creator or discovery topic." };
      }
      const timeline = await provider.getUserTimeline(externalUserId, { maxResults });
      const usageId = await recordProviderUsage(timeline.usage, {
        jobId: job.id,
        agentType: "background_creator_timeline",
      });
      const profiles = timeline.profile ? [timeline.profile] : [];
      const qualified = await qualifyDiscoveryPosts({
        query,
        posts: timeline.posts,
        profiles,
        jobId: job.id,
        agentType: "background_creator_timeline",
        audience: job.payload.performance_audience === "smaller" ? "smaller" : "any",
        // The timeline has already been fetched. Avoid ordering another paid timeline for its own posts.
        maxAuthorLookups: 0,
      });
      if (qualified.posts.length === 0) return { externalUserId, uniqueNewPosts: 0 };

      const authorIds = new Set(qualified.posts.map((post) => post.authorExternalId));
      const ingested = await ingestNormalizedBatch({
        profiles: profiles.filter((profile) => authorIds.has(profile.externalId)),
        posts: qualified.posts,
        defaultTopicId: typeof job.payload.topic_id === "string" ? job.payload.topic_id : null,
      });
      if (usageId) {
        const { error } = await db.from("provider_usage").update({
          unique_records_ingested: ingested.uniqueNewPosts,
          duplicate_records_skipped: ingested.duplicatePostsUpdated,
        }).eq("id", usageId);
        if (error) console.error("Could not update timeline usage counts.", error.message);
      }

      return {
        externalUserId,
        uniqueNewPosts: ingested.uniqueNewPosts,
        snapshotsInserted: ingested.snapshotsInserted,
      };
    }

    case "batch_metrics_refresh": {
      await assertCollectionAllowed();
      const provider = getSocialDataProvider("x");
      const allIds = Array.isArray(job.payload.external_post_ids)
        ? (job.payload.external_post_ids as string[]).slice(0, 24)
        : [];
      if (allIds.length === 0) return { skipped: true };

      let totalRefreshed = 0;
      let tombstoned = 0;

      for (let i = 0; i < allIds.length; i += 6) {
        const chunk = allIds.slice(i, i + 6);
        const batch = await provider.batchLookupPosts(chunk);
        const requested = new Set(chunk);
        const usageId = await recordProviderUsage(batch.usage, {
          jobId: job.id,
          agentType: "background_metrics_refresh",
        });
        const refresh = await refreshExistingPostMetrics(
          batch.posts.filter((post) => requested.has(post.externalId))
        );
        totalRefreshed += refresh.snapshotsInserted;
        if (usageId && refresh.duplicatePostsUpdated) {
          await db.from("provider_usage").update({
            duplicate_records_skipped: refresh.duplicatePostsUpdated,
          }).eq("id", usageId);
        }

        // Automatically propagate tombstones for any requested posts reported deleted/protected.
        for (const unavail of batch.unavailablePostIds) {
          if (!requested.has(unavail.externalId)) continue;
          const { data: ok } = await db.rpc("propagate_post_tombstone", {
            p_platform_slug: "x",
            p_external_id: unavail.externalId,
            p_reason: unavail.reason,
          });
          if (ok) tombstoned += 1;
        }
      }

      return {
        refreshed: totalRefreshed,
        tombstoned,
      };
    }

    case "creator_request_ingest": {
      await assertCollectionAllowed();
      const provider = getSocialDataProvider("x");
      const requestId = String(job.payload.creator_request_id ?? "");
      const username = String(job.payload.username ?? "");

      await db
        .from("creator_requests")
        .update({ status: "processing", updated_at: new Date().toISOString() })
        .eq("id", requestId);

      const lookup = await provider.lookupProfileByUsername(username);
      await recordProviderUsage(lookup.usage, {
        uniqueRecordsIngested: lookup.profile ? 1 : 0,
        jobId: job.id,
        agentType: "user_creator_request",
      });

      if (!lookup.profile) {
        await db
          .from("creator_requests")
          .update({ status: "not_found", updated_at: new Date().toISOString() })
          .eq("id", requestId);
        return { username, status: "not_found" };
      }

      if (lookup.profile.isProtected) {
        await db
          .from("creator_requests")
          .update({ status: "protected", updated_at: new Date().toISOString() })
          .eq("id", requestId);
        return { username, status: "protected" };
      }

      const timeline = await provider.getUserTimeline(lookup.profile.externalId, {
        maxResults: 10,
      });
      const ingested = await ingestNormalizedBatch({
        profiles: [lookup.profile],
        posts: timeline.posts,
      });
      await recordProviderUsage(timeline.usage, {
        uniqueRecordsIngested: ingested.uniqueNewPosts,
        duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
        jobId: job.id,
        agentType: "user_creator_request",
      });

      const { data: profRow } = await db
        .from("profiles")
        .select("id")
        .eq("external_id", lookup.profile.externalId)
        .maybeSingle();

      await db
        .from("creator_requests")
        .update({
          status: "completed",
          resolved_profile_id: profRow?.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", requestId);

      return {
        username,
        status: "completed",
        uniqueNewPosts: ingested.uniqueNewPosts,
      };
    }

    case "topic_classify": {
      const { data: topics } = await db
        .from("topics")
        .select("id, slug")
        .eq("active", true);
      if (!topics || topics.length === 0) return { classified: 0 };

      const slugToId = new Map(topics.map((t) => [String(t.slug), String(t.id)]));
      const { data: posts } = await db
        .from("posts")
        .select("id, text, content_hash")
        .eq("deletion_state", "active")
        .order("created_at", { ascending: false })
        .limit(15);

      if (!posts || posts.length === 0) return { classified: 0 };

      const classified = await classifyPostTopicsWithGrok({
        posts: posts.map((p) => ({
          id: String(p.id),
          text: String(p.text),
          contentHash: String(p.content_hash),
        })),
        allowedSlugs: Array.from(slugToId.keys()),
      });

      let links = 0;
      const touchedTopics: string[] = [];
      for (const [postId, entry] of classified.entries()) {
        for (const t of entry.topics) {
          const topicId = slugToId.get(t.slug);
          if (!topicId) continue;
          const { error } = await db.from("post_topics").upsert(
            {
              post_id: postId,
              topic_id: topicId,
              confidence: t.confidence,
              classifier_source: "grok",
              model_name: entry.model,
              prompt_version: entry.promptVersion,
            },
            { onConflict: "post_id,topic_id" }
          );
          if (!error) {
            links += 1;
            touchedTopics.push(topicId);
          }
        }
      }
      if (touchedTopics.length > 0) {
        await refreshTopicCounts(touchedTopics);
      }
      return { classifiedPosts: classified.size, topicLinks: links };
    }

    case "compliance_sweep": {
      await assertCollectionAllowed();
      const provider = getSocialDataProvider("x");
      const { data: samplePosts } = await db
        .from("posts")
        .select("external_id")
        .eq("deletion_state", "active")
        .order("updated_at", { ascending: true })
        .limit(6);

      if (!samplePosts || samplePosts.length === 0) {
        return { checked: 0, tombstoned: 0 };
      }

      const batch = await provider.batchLookupPosts(
        samplePosts.map((p) => String(p.external_id))
      );
      await recordProviderUsage(batch.usage, {
        jobId: job.id,
        agentType: "background_compliance",
      });

      let tombstoned = 0;
      for (const missing of batch.unavailablePostIds) {
        const { data: ok } = await db.rpc("propagate_post_tombstone", {
          p_platform_slug: "x",
          p_external_id: missing.externalId,
          p_reason: `Compliance sweep: ${missing.reason}`,
        });
        if (ok) tombstoned += 1;
      }

      return { checked: samplePosts.length, tombstoned };
    }

    case "alert_dispatch": {
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const today = dayStart.toISOString();
      const weekStart = new Date(dayStart.getTime() - 6 * 86_400_000).toISOString();
      const { data: searches, error } = await db
        .from("saved_searches")
        .select("id, user_id, name, query_text, filters, sort_by, alert_frequency, last_alerted_at, user_profiles!inner(email_alerts_opt_in)")
        .eq("alert_enabled", true)
        .eq("user_profiles.email_alerts_opt_in", true)
        .or([
          `and(alert_frequency.eq.daily,or(last_alerted_at.is.null,last_alerted_at.lt.${today}))`,
          `and(alert_frequency.eq.weekly,or(last_alerted_at.is.null,last_alerted_at.lt.${weekStart}))`,
        ].join(","))
        .order("last_alerted_at", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: true })
        .limit(25);
      if (error) throw new Error("Could not load scheduled email digests.");

      let sentCount = 0;
      for (const s of searches ?? []) {
        const periodDays = s.alert_frequency === "weekly" ? 7 : 1;
        const filters = (s.filters ?? {}) as Record<string, unknown>;
        const savedFrom = typeof filters.dateFrom === "string" ? Date.parse(filters.dateFrom) : NaN;
        const lastAlert = Date.parse(String(s.last_alerted_at ?? ""));
        const dateFrom = new Date(Math.max(
          Number.isFinite(lastAlert) ? lastAlert : Date.now() - periodDays * 86_400_000,
          Number.isFinite(savedFrom) ? savedFrom : 0
        )).toISOString();

        const searchResult = await executePostSearch({
          ...filters,
          q: s.query_text,
          dateFrom,
          sortBy: s.sort_by,
          limit: 5,
        });
        if (searchResult.items.length === 0) continue;

        const { data: auth, error: authError } = await db.auth.admin.getUserById(String(s.user_id));
        if (authError || !auth.user?.email_confirmed_at || !auth.user.email) continue;

        const emailRes = await sendSavedSearchDigestEmail({
          to: auth.user.email,
          searchName: String(s.name),
          posts: searchResult.items,
          idempotencyKey: `saved-search-digest/${s.id}/${today.slice(0, 10)}`,
        });

        const { error: alertError } = await db.from("alerts").insert({
          user_id: s.user_id,
          saved_search_id: s.id,
          alert_type: "saved_search_digest",
          status: emailRes.sent ? "sent" : "failed",
          sent_at: emailRes.sent ? new Date().toISOString() : null,
          error_message: emailRes.error ?? null,
          payload: { matched_count: searchResult.items.length },
        });

        if (emailRes.sent) {
          sentCount += 1;
          const { error: scheduleError } = await db
            .from("saved_searches")
            .update({ last_alerted_at: new Date().toISOString() })
            .eq("id", s.id);
          if (scheduleError) throw new Error("Could not advance the sent digest schedule.");
        }
        if (alertError) console.error("Could not record digest delivery.", alertError.message);
      }

      return { digestsSent: sentCount };
    }

    case "agent_follow_up_lead":
      return { skipped: true, reason: "Private user research follow-up." };

    case "agent_emerging_topics":
    case "agent_opportunity_scout":
    case "agent_refresh_briefings": {
      const { runAutonomousAgentCycle } = await import("@/lib/intelligence/agents");
      const res = await runAutonomousAgentCycle();
      return res as Record<string, unknown>;
    }

    default:
      return { skipped: true, reason: `Unhandled job type: ${job.job_type}` };
  }
}
