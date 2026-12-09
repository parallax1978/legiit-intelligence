import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getRuntimeCapabilities } from "@/lib/env";
import { hashContent } from "@/lib/crypto/tokens";
import { hasConsistentPerformanceCounts } from "@/lib/intelligence/performance-proof";
import {
  FORMULA_VERSION,
  computeEngagement,
  computeFullPostScore,
  type ComparablePostSample,
  type MetricSnapshotInput,
} from "@/lib/scoring/engine";
import type {
  NormalizedPost,
  NormalizedProfile,
  ProviderUsageEvent,
} from "@/lib/providers/types";
import type { ContentFormat } from "@/lib/supabase/types";

export class CollectionGateBlockedError extends Error {
  public readonly reasons: string[];
  constructor(reasons: string[]) {
    super(`Collection blocked: ${reasons.join(" ")}`);
    this.name = "CollectionGateBlockedError";
    this.reasons = reasons;
  }
}

export async function assertCollectionAllowed(): Promise<void> {
  const caps = getRuntimeCapabilities();
  const reasons: string[] = [];

  if (!caps.collectionEnvEnabled) {
    reasons.push("COLLECTION_ENABLED environment flag is false.");
  }
  if (!caps.xaiConfigured) {
    reasons.push("XAI_API_KEY is not configured.");
  }
  const db = createServiceRoleClient();
  if (!db) {
    reasons.push("Supabase service role is not configured.");
    throw new CollectionGateBlockedError(reasons);
  }

  const { data } = await db
    .from("system_settings")
    .select("key, value")
    .in("key", ["collection_enabled", "emergency_stop", "rights_verified"]);

  const map = new Map(
    (data ?? []).map((r) => [r.key as string, r.value as Record<string, unknown>])
  );
  if (map.get("emergency_stop")?.enabled) {
    reasons.push("Emergency Stop is active.");
  }
  if (!map.get("rights_verified")?.verified) {
    reasons.push("Owner has not marked xAI Grok data-use rights as verified.");
  }
  if (!map.get("collection_enabled")?.enabled) {
    reasons.push("Owner collection master switch is disabled in Admin.");
  }

  if (reasons.length > 0) {
    throw new CollectionGateBlockedError(reasons);
  }
}

export async function recordProviderUsage(
  usage: ProviderUsageEvent,
  options?: {
    uniqueRecordsIngested?: number;
    duplicateRecordsSkipped?: number;
    jobId?: string;
    userId?: string | null;
    sessionId?: string | null;
    agentType?: string | null;
    cacheHit?: boolean;
  }
): Promise<string | null> {
  const db = createServiceRoleClient();
  if (!db) return null;

  const { data } = await db
    .from("provider_usage")
    .insert({
      provider: usage.provider,
      model_name: usage.modelName ?? "grok-4.20-0309-non-reasoning",
      endpoint: usage.endpoint,
      operation: usage.operation,
      request_count: usage.requestCount,
      records_returned: usage.recordsReturned,
      unique_records_ingested: options?.uniqueRecordsIngested ?? 0,
      duplicate_records_skipped: options?.duplicateRecordsSkipped ?? 0,
      tokens_in: usage.tokensIn ?? 0,
      tokens_out: usage.tokensOut ?? 0,
      cached_tokens: usage.cachedTokens ?? 0,
      reasoning_tokens: usage.reasoningTokens ?? 0,
      x_search_calls: usage.xSearchCalls ?? 0,
      x_posts_fetched: usage.xPostsFetched ?? 0,
      x_users_fetched: usage.xUsersFetched ?? 0,
      http_status: usage.httpStatus,
      latency_ms: usage.latencyMs,
      rate_limit_remaining: usage.rateLimit.remaining,
      rate_limit_reset_at: usage.rateLimit.resetAtIso,
      actual_cost_usd: usage.actualCostUsd ?? null,
      estimated_cost_usd: usage.estimatedCostUsd,
      cost_source:
        options?.cacheHit
          ? "cached"
          : usage.costSource ?? (usage.actualCostUsd != null ? "provider_reported" : "estimated"),
      cache_hit: Boolean(options?.cacheHit),
      job_id: options?.jobId ?? null,
      user_id: options?.userId ?? null,
      session_id: options?.sessionId ?? null,
      agent_type: options?.agentType ?? (options?.jobId ? "background_worker" : null),
    })
    .select("id")
    .maybeSingle();

  return data?.id ? String(data.id) : null;
}

export async function refreshTopicCounts(topicIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(topicIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const db = createServiceRoleClient();
  if (!db) return;

  const cutoffIso = new Date(Date.now() - 7 * 86_400_000).toISOString();

  for (const topicId of uniqueIds) {
    const { data: rows } = await db
      .from("post_topics")
      .select("post_id, posts!inner(author_profile_id, deletion_state, published_at)")
      .eq("topic_id", topicId)
      .eq("posts.deletion_state", "active")
      .gte("posts.published_at", cutoffIso);

    const postIds = new Set<string>();
    const creatorIds = new Set<string>();
    for (const row of rows ?? []) {
      postIds.add(String(row.post_id));
      const p = Array.isArray(row.posts) ? row.posts[0] : row.posts;
      if (p?.author_profile_id) creatorIds.add(String(p.author_profile_id));
    }

    await db
      .from("topics")
      .update({
        post_count_7d: postIds.size,
        creator_count_7d: creatorIds.size,
        updated_at: new Date().toISOString(),
      })
      .eq("id", topicId);
  }
}

export interface IngestionBatchSummary {
  profilesUpserted: number;
  postsSeen: number;
  uniqueNewPosts: number;
  duplicatePostsUpdated: number;
  snapshotsInserted: number;
  scoresRecomputed: number;
  discoveredAuthorExternalIds: string[];
}

function latestObservedMetrics(post: NormalizedPost, engagement: ReturnType<typeof computeEngagement>) {
  return {
    latest_impressions: post.metrics.impressions,
    latest_likes: post.metrics.likes,
    latest_replies: post.metrics.replies,
    latest_reposts: post.metrics.reposts,
    latest_quotes: post.metrics.quotes,
    latest_bookmarks: post.metrics.bookmarks,
    latest_engagement: engagement.engagementTotal,
    latest_metrics_observed_at: post.metrics.observedAt,
    updated_at: new Date().toISOString(),
  };
}

async function appendPostMetrics(
  db: NonNullable<ReturnType<typeof createServiceRoleClient>>,
  post: NormalizedPost,
  postId: string,
  engagement: ReturnType<typeof computeEngagement>,
) {
  const { error } = await db.from("post_metrics").insert({
    post_id: postId,
    observed_at: post.metrics.observedAt,
    impressions: post.metrics.impressions,
    likes: post.metrics.likes,
    replies: post.metrics.replies,
    reposts: post.metrics.reposts,
    quotes: post.metrics.quotes,
    bookmarks: post.metrics.bookmarks,
    engagement_total: engagement.engagementTotal,
    engagement_definition_version: engagement.definitionVersion,
    source_provider: post.provenance.provider,
    raw_metric_keys: post.metrics.rawMetricKeys,
  });
  return !error;
}

export async function refreshExistingPostMetrics(posts: NormalizedPost[]): Promise<{
  snapshotsInserted: number;
  duplicatePostsUpdated: number;
}> {
  const db = createServiceRoleClient();
  if (!db) throw new Error("Supabase service client required for metric refresh.");
  const candidates = new Map(posts.map((post) => [post.externalId, post]));
  if (candidates.size === 0) return { snapshotsInserted: 0, duplicatePostsUpdated: 0 };

  const { data, error } = await db
    .from("posts")
    .select("id, external_id, provenance, profiles!posts_author_profile_id_fkey(deletion_state,is_protected), platforms!inner(slug)")
    .eq("platforms.slug", "x")
    .eq("deletion_state", "active")
    .in("external_id", [...candidates.keys()]);
  if (error) throw new Error("Could not load active posts for metric refresh.");

  let snapshotsInserted = 0;
  let duplicatePostsUpdated = 0;
  for (const row of data ?? []) {
    const post = candidates.get(row.external_id);
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    if (!post || profile?.deletion_state !== "active" || profile.is_protected !== false ||
        !hasConsistentPerformanceCounts(post.metrics) || !post.metrics.rawMetricKeys.length) continue;

    const engagement = computeEngagement(post.metrics);
    if (!await appendPostMetrics(db, post, row.id, engagement)) continue;
    snapshotsInserted += 1;

    // A qualified observation remains pinned to the proof that made it displayable.
    if (row.provenance?.performanceQualification) continue;

    const { data: updated } = await db
      .from("posts")
      .update(latestObservedMetrics(post, engagement))
      .eq("id", row.id)
      .eq("deletion_state", "active")
      .is("provenance->performanceQualification", null)
      .or(`latest_metrics_observed_at.is.null,latest_metrics_observed_at.lte.${post.metrics.observedAt}`)
      .select("id")
      .maybeSingle();
    if (updated) duplicatePostsUpdated += 1;
  }

  return { snapshotsInserted, duplicatePostsUpdated };
}

/**
 * Idempotent ingestion pipeline:
 * - Upserts profiles (preserving previously verified non-null metadata when a later search omits it) & appends profile_metrics snapshot.
 * - Upserts posts keyed by (platform_id, external_id) so repeated ingestion NEVER duplicates posts.
 * - Appends timestamped post_metrics snapshot with NULL preserved for unavailable fields.
 * - Recomputes deterministic scores from persisted snapshots & author baselines.
 * - Updates 7-day topic post & creator counts.
 */
export async function ingestNormalizedBatch(params: {
  profiles: NormalizedProfile[];
  posts: NormalizedPost[];
  defaultTopicId?: string | null;
}): Promise<IngestionBatchSummary> {
  const db = createServiceRoleClient();
  if (!db) {
    throw new Error("Supabase service client required for ingestion.");
  }

  const { data: xPlatform, error: platErr } = await db
    .from("platforms")
    .select("id")
    .eq("slug", "x")
    .single();
  if (platErr || !xPlatform) {
    throw new Error("Platform row for 'x' missing from database.");
  }
  const platformId = String(xPlatform.id);

  // 1. Upsert profiles
  const profileIdByExternalId = new Map<string, { id: string; followers: number | null }>();
  const discoveredAuthorExternalIds: string[] = [];
  let profilesUpserted = 0;

  for (const profile of params.profiles) {
    if (profile.isProtected) continue;

    const { data: existing } = await db
      .from("profiles")
      .select(
        "id, deletion_state, display_name, bio, verified_type, profile_image_url, followers_count, following_count, post_count, listed_count, account_created_at"
      )
      .eq("platform_id", platformId)
      .eq("external_id", profile.externalId)
      .maybeSingle();

    if (existing?.deletion_state === "tombstoned") {
      // Respect existing tombstone — never re-hydrate tombstoned profiles
      continue;
    }

    const mergedFollowers =
      profile.followersCount !== null
        ? profile.followersCount
        : existing?.followers_count !== null && existing?.followers_count !== undefined
          ? Number(existing.followers_count)
          : null;
    const mergedFollowing =
      profile.followingCount !== null
        ? profile.followingCount
        : existing?.following_count !== null && existing?.following_count !== undefined
          ? Number(existing.following_count)
          : null;
    const mergedPosts =
      profile.postCount !== null
        ? profile.postCount
        : existing?.post_count !== null && existing?.post_count !== undefined
          ? Number(existing.post_count)
          : null;
    const mergedListed =
      profile.listedCount !== null
        ? profile.listedCount
        : existing?.listed_count !== null && existing?.listed_count !== undefined
          ? Number(existing.listed_count)
          : null;

    const { data: upserted, error } = await db
      .from("profiles")
      .upsert(
        {
          platform_id: platformId,
          external_id: profile.externalId,
          username: profile.username,
          display_name: profile.displayName ?? existing?.display_name ?? null,
          bio: profile.bio ?? existing?.bio ?? null,
          verified_type: profile.verifiedType ?? existing?.verified_type ?? null,
          profile_image_url: profile.profileImageUrl ?? existing?.profile_image_url ?? null,
          canonical_url: profile.canonicalUrl,
          is_protected: false,
          deletion_state: "active",
          followers_count: mergedFollowers,
          following_count: mergedFollowing,
          post_count: mergedPosts,
          listed_count: mergedListed,
          account_created_at: profile.accountCreatedAt ?? existing?.account_created_at ?? null,
          last_observed_at: profile.observedAt,
          provenance: profile.provenance,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "platform_id,external_id" }
      )
      .select("id, followers_count")
      .single();

    if (!error && upserted) {
      profilesUpserted += 1;
      if (!existing) {
        discoveredAuthorExternalIds.push(profile.externalId);
      }
      profileIdByExternalId.set(profile.externalId, {
        id: String(upserted.id),
        followers:
          upserted.followers_count === null ? null : Number(upserted.followers_count),
      });

      if (profile.followersCount !== null || profile.postCount !== null) {
        await db.from("profile_metrics").insert({
          profile_id: upserted.id,
          observed_at: profile.observedAt,
          followers_count: profile.followersCount,
          following_count: profile.followingCount,
          post_count: profile.postCount,
          listed_count: profile.listedCount,
          source_provider: profile.provenance.provider,
        });
      }
    }
  }

  // 2. Upsert English posts + append timestamped metric snapshots
  let uniqueNewPosts = 0;
  let duplicatePostsUpdated = 0;
  let snapshotsInserted = 0;
  const affectedPostIds: Array<{
    postId: string;
    authorProfileId: string;
    contentFormat: ContentFormat;
    authorFollowers: number | null;
  }> = [];

  for (const post of params.posts) {
    if (post.language.toLowerCase() !== "en") continue;

    let authorRef = profileIdByExternalId.get(post.authorExternalId);
    if (!authorRef) {
      const { data: dbProf } = await db
        .from("profiles")
        .select("id, followers_count, deletion_state, is_protected")
        .eq("platform_id", platformId)
        .eq("external_id", post.authorExternalId)
        .maybeSingle();

      if (dbProf && dbProf.deletion_state === "active" && !dbProf.is_protected) {
        authorRef = {
          id: String(dbProf.id),
          followers: dbProf.followers_count === null ? null : Number(dbProf.followers_count),
        };
        profileIdByExternalId.set(post.authorExternalId, authorRef);
      }
    }
    if (!authorRef) continue;

    const { data: existingPost } = await db
      .from("posts")
      .select("id, deletion_state")
      .eq("platform_id", platformId)
      .eq("external_id", post.externalId)
      .maybeSingle();

    if (existingPost?.deletion_state === "tombstoned") {
      continue;
    }

    const engagement = computeEngagement(post.metrics);
    const contentHash = hashContent(post.text);

    const { data: upsertedPost, error: postErr } = await db
      .from("posts")
      .upsert(
        {
          platform_id: platformId,
          external_id: post.externalId,
          author_profile_id: authorRef.id,
          author_external_id: post.authorExternalId,
          text: post.text,
          content_format: post.contentFormat,
          post_type: post.postType,
          language: "en",
          published_at: post.publishedAt,
          conversation_id: post.conversationId,
          referenced_post_external_id: post.referencedPostExternalId,
          canonical_url: post.canonicalUrl,
          deletion_state: "active",
          has_media: post.hasMedia,
          media_types: post.mediaTypes,
          entities: post.entities,
          content_hash: contentHash,
          ...latestObservedMetrics(post, engagement),
          provenance: post.provenance,
        },
        { onConflict: "platform_id,external_id" }
      )
      .select("id")
      .single();

    if (postErr || !upsertedPost) continue;

    if (existingPost) duplicatePostsUpdated += 1;
    else uniqueNewPosts += 1;

    const postId = String(upsertedPost.id);

    if (await appendPostMetrics(db, post, postId, engagement)) snapshotsInserted += 1;

    if (params.defaultTopicId) {
      await db.from("post_topics").upsert(
        {
          post_id: postId,
          topic_id: params.defaultTopicId,
          confidence: 0.65,
          classifier_source: "keyword",
          content_hash: contentHash,
        },
        { onConflict: "post_id,topic_id" }
      );
    }

    affectedPostIds.push({
      postId,
      authorProfileId: authorRef.id,
      contentFormat: post.contentFormat,
      authorFollowers: authorRef.followers,
    });
  }

  // 3. Recompute deterministic scores concurrently from persisted snapshots & author samples
  const scoreResults = await Promise.all(
    affectedPostIds.map((target) => recomputeScoreForPost(target))
  );
  const scoresRecomputed = scoreResults.filter(Boolean).length;

  // 4. Refresh 7-day topic counts
  if (params.defaultTopicId) {
    await refreshTopicCounts([params.defaultTopicId]);
  }

  return {
    profilesUpserted,
    postsSeen: params.posts.length,
    uniqueNewPosts,
    duplicatePostsUpdated,
    snapshotsInserted,
    scoresRecomputed,
    discoveredAuthorExternalIds,
  };
}

export async function recomputeScoreForPost(params: {
  postId: string;
  authorProfileId: string;
  contentFormat: ContentFormat;
  authorFollowers: number | null;
}): Promise<boolean> {
  const db = createServiceRoleClient();
  if (!db) return false;

  const [{ data: snapshots }, { data: peerPosts }] = await Promise.all([
    db
      .from("post_metrics")
      .select("observed_at, impressions, likes, replies, reposts, quotes, bookmarks")
      .eq("post_id", params.postId)
      .order("observed_at", { ascending: true })
      .limit(50),
    db
      .from("posts")
      .select("id, published_at, content_format, latest_impressions, latest_engagement")
      .eq("author_profile_id", params.authorProfileId)
      .eq("content_format", params.contentFormat)
      .eq("deletion_state", "active")
      .order("published_at", { ascending: false })
      .limit(100),
  ]);

  const snapshotInputs: MetricSnapshotInput[] = (snapshots ?? []).map((s) => ({
    observedAt: String(s.observed_at),
    impressions: s.impressions === null ? null : Number(s.impressions),
    likes: s.likes === null ? null : Number(s.likes),
    replies: s.replies === null ? null : Number(s.replies),
    reposts: s.reposts === null ? null : Number(s.reposts),
    quotes: s.quotes === null ? null : Number(s.quotes),
    bookmarks: s.bookmarks === null ? null : Number(s.bookmarks),
  }));

  const comparablePeers: ComparablePostSample[] = (peerPosts ?? []).map((p) => ({
    postId: String(p.id),
    publishedAt: String(p.published_at),
    contentFormat: p.content_format as ContentFormat,
    ageMatchedImpressions: null,
    ageMatchedEngagement: null,
    lifetimeImpressions:
      p.latest_impressions === null ? null : Number(p.latest_impressions),
    lifetimeEngagement:
      p.latest_engagement === null ? null : Number(p.latest_engagement),
  }));

  const computed = computeFullPostScore({
    postId: params.postId,
    contentFormat: params.contentFormat,
    authorFollowers: params.authorFollowers,
    snapshots: snapshotInputs,
    sameAuthorPosts: comparablePeers,
  });

  const { error } = await db.from("scores").upsert(
    {
      post_id: params.postId,
      formula_version: FORMULA_VERSION,
      computed_at: new Date().toISOString(),
      engagement_total: computed.engagementTotal,
      engagement_rate: computed.engagementRate,
      follower_efficiency: computed.followerEfficiency,
      outlier_score: computed.outlier.outlierScore,
      outlier_metric_basis: computed.outlier.metricBasis,
      outlier_comparison_mode: computed.outlier.comparisonMode,
      outlier_sample_size: computed.outlier.sampleSize,
      outlier_confidence: computed.outlier.confidence,
      velocity_per_hour: computed.kinematics.velocityPerHour,
      velocity_metric_basis: computed.kinematics.velocityMetricBasis,
      velocity_correction_flagged: computed.kinematics.velocityCorrectionFlagged,
      acceleration_per_hour_sq: computed.kinematics.accelerationPerHourSq,
      acceleration_correction_flagged: computed.kinematics.accelerationCorrectionFlagged,
      snapshot_count: computed.snapshotCount,
      missing_fields: computed.missingFields,
    },
    { onConflict: "post_id,formula_version" }
  );

  return !error;
}
