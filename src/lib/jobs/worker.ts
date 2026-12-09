import "server-only";
import crypto from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { ProviderError } from "@/lib/providers/types";
import {
  CollectionGateBlockedError,
  assertCollectionAllowed,
  ingestNormalizedBatch,
  recordProviderUsage,
  refreshTopicCounts,
} from "@/lib/ingestion/pipeline";
import { classifyPostTopicsWithGrok } from "@/lib/ai/client";
import { sendOpsAnomalyEmail, sendSavedSearchDigestEmail } from "@/lib/email/mailer";
import { executePostSearch } from "@/lib/search/filters";
import { getIntelligencePolicy } from "@/lib/config/intelligence-policy";

interface LeasedJob {
  id: string;
  job_type: string;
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

async function executeSingleJob(job: LeasedJob): Promise<Record<string, unknown>> {
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client missing.");

  switch (job.job_type) {
    case "discovery_search": {
      await assertCollectionAllowed();
      const policy = await getIntelligencePolicy();
      const provider = getSocialDataProvider("x");
      const queryText = String(job.payload.query_text ?? "").trim();
      const discoveryQueryId = job.payload.discovery_query_id as string | undefined;
      const topicId = (job.payload.topic_id as string | null) ?? null;
      const sinceId = job.payload.since_id as string | undefined;
      const maxResults = Math.max(
        5,
        Math.min(Number(job.payload.max_results ?? policy.maxResultsPerSearch), 12)
      );

      if (!queryText) return { skipped: true, reason: "Empty discovery query" };

      const normalizedQuery = queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const queryHash = crypto.createHash("sha256").update(normalizedQuery).digest("hex");

      // Check query_dedupe_ledger to prevent repeating identical X searches within freshness window
      const { data: ledgerRow } = await db
        .from("query_dedupe_ledger")
        .select("cooldown_until, executions_count")
        .eq("query_hash", queryHash)
        .maybeSingle();

      if (ledgerRow && new Date(String(ledgerRow.cooldown_until)).getTime() > Date.now()) {
        return {
          skipped: true,
          reason: "query_cooldown_active",
          queryText,
          cooldownUntil: ledgerRow.cooldown_until,
        };
      }

      const searchRes = await provider.searchPosts(queryText, {
        maxResults,
        sinceId,
        maxTurns: policy.maxSearchTurns,
      });

      const ingested = await ingestNormalizedBatch({
        profiles: searchRes.profiles,
        posts: searchRes.posts,
        defaultTopicId: topicId,
      });

      await recordProviderUsage(searchRes.usage, {
        uniqueRecordsIngested: ingested.uniqueNewPosts,
        duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
        jobId: job.id,
        agentType: "background_discovery",
      });

      // Record execution in query_dedupe_ledger using owner's configured discoveryCooldownHours
      const cooldownHours =
        ingested.uniqueNewPosts > 0
          ? policy.discoveryCooldownHours
          : Math.max(policy.discoveryCooldownHours * 2, 12);
      await db.from("query_dedupe_ledger").upsert(
        {
          query_hash: queryHash,
          normalized_query: normalizedQuery,
          last_executed_at: new Date().toISOString(),
          executions_count: Number(ledgerRow?.executions_count ?? 0) + 1,
          last_posts_fetched: searchRes.posts.length,
          last_unique_ingested: ingested.uniqueNewPosts,
          last_cost_usd: searchRes.usage.estimatedCostUsd,
          cooldown_until: new Date(Date.now() + cooldownHours * 3_600_000).toISOString(),
        },
        { onConflict: "query_hash" }
      );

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
              Number(existingDq?.estimated_cost_usd ?? 0) + searchRes.usage.estimatedCostUsd,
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
            payload: { external_user_id: externalUserId, max_results: policy.maxResultsPerSearch },
          });
        }
      }

      return {
        fetched: searchRes.posts.length,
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

      const cleanHandle = externalUserId.startsWith("handle:")
        ? externalUserId.slice("handle:".length)
        : externalUserId;

      // Enrich live follower count via x_user_search if not yet observed on this profile
      const { data: existingProf } = await db
        .from("profiles")
        .select("followers_count")
        .eq("external_id", externalUserId)
        .maybeSingle();

      const enrichedProfiles = [];
      if (existingProf?.followers_count === null || existingProf?.followers_count === undefined) {
        const lookup = await provider.lookupProfileByUsername(cleanHandle);
        await recordProviderUsage(lookup.usage, {
          uniqueRecordsIngested: lookup.profile ? 1 : 0,
          jobId: job.id,
          agentType: "background_creator_timeline",
        });
        if (lookup.profile && !lookup.profile.isProtected) {
          enrichedProfiles.push(lookup.profile);
        }
      }

      const timeline = await provider.getUserTimeline(externalUserId, { maxResults });
      if (timeline.profile && enrichedProfiles.length === 0) {
        enrichedProfiles.push(timeline.profile);
      }

      const ingested = await ingestNormalizedBatch({
        profiles: enrichedProfiles,
        posts: timeline.posts,
      });

      await recordProviderUsage(timeline.usage, {
        uniqueRecordsIngested: ingested.uniqueNewPosts,
        duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
        jobId: job.id,
        agentType: "background_creator_timeline",
      });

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
        const ingested = await ingestNormalizedBatch({
          profiles: batch.profiles,
          posts: batch.posts,
        });

        await recordProviderUsage(batch.usage, {
          uniqueRecordsIngested: ingested.uniqueNewPosts,
          duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
          jobId: job.id,
          agentType: "background_metrics_refresh",
        });

        totalRefreshed += batch.posts.length;

        // Automatically propagate tombstones for any posts reported deleted/protected
        for (const unavail of batch.unavailablePostIds) {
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
      const { data: searches } = await db
        .from("saved_searches")
        .select("id, user_id, name, query_text, filters, sort_by, alert_frequency, last_alerted_at, user_profiles!inner(email, email_alerts_opt_in)")
        .eq("alert_enabled", true)
        .neq("alert_frequency", "off")
        .limit(25);

      let sentCount = 0;
      for (const s of searches ?? []) {
        const profile = Array.isArray(s.user_profiles)
          ? s.user_profiles[0]
          : s.user_profiles;
        if (!profile?.email_alerts_opt_in || !profile?.email) continue;

        const searchResult = await executePostSearch({
          ...(s.filters as Record<string, unknown>),
          q: s.query_text,
          sortBy: s.sort_by,
          limit: 5,
        });
        if (searchResult.items.length === 0) continue;

        const emailRes = await sendSavedSearchDigestEmail({
          to: String(profile.email),
          searchName: String(s.name),
          posts: searchResult.items,
        });

        await db.from("alerts").insert({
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
          await db
            .from("saved_searches")
            .update({ last_alerted_at: new Date().toISOString() })
            .eq("id", s.id);
        }
      }

      return { digestsSent: sentCount };
    }

    case "agent_follow_up_lead": {
      await assertCollectionAllowed();
      const leadTopic = String(job.payload.lead_topic ?? "").trim();
      if (!leadTopic) return { skipped: true };

      const normalizedLead = leadTopic
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const leadHash = crypto.createHash("sha256").update(normalizedLead).digest("hex");
      const { data: ledgerRow } = await db
        .from("query_dedupe_ledger")
        .select("cooldown_until, executions_count")
        .eq("query_hash", leadHash)
        .maybeSingle();

      if (ledgerRow && new Date(String(ledgerRow.cooldown_until)).getTime() > Date.now()) {
        return { skipped: true, reason: "query_cooldown_active", leadTopic };
      }

      const provider = getSocialDataProvider("x");
      const searchRes = await provider.searchPosts(leadTopic, { maxResults: 8, maxTurns: 1 });
      const ingested = await ingestNormalizedBatch({
        profiles: searchRes.profiles,
        posts: searchRes.posts,
      });
      await recordProviderUsage(searchRes.usage, {
        uniqueRecordsIngested: ingested.uniqueNewPosts,
        duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
        jobId: job.id,
        agentType: "background_follow_up_lead",
      });
      await db.from("query_dedupe_ledger").upsert(
        {
          query_hash: leadHash,
          normalized_query: normalizedLead,
          last_executed_at: new Date().toISOString(),
          executions_count: Number(ledgerRow?.executions_count ?? 0) + 1,
          last_posts_fetched: searchRes.posts.length,
          last_unique_ingested: ingested.uniqueNewPosts,
          last_cost_usd: searchRes.usage.estimatedCostUsd,
          cooldown_until: new Date(Date.now() + 12 * 3_600_000).toISOString(),
        },
        { onConflict: "query_hash" }
      );
      return {
        leadTopic,
        fetched: searchRes.posts.length,
        uniqueNewPosts: ingested.uniqueNewPosts,
        discoveredAuthors: ingested.discoveredAuthorExternalIds.length,
      };
    }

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
