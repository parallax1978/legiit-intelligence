import "server-only";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import {
  computeCreatorGrowth,
  computeTopicTrend,
  computeUsernameGrade,
  type CreatorGrowthSummary,
  type TopicTrendEvaluation,
  type UsernameGradeReport,
} from "@/lib/scoring/engine";
import { executePostSearch } from "@/lib/search/filters";
import { applyIndexedOutlierEvidence, indexedPerformanceQualification } from "@/lib/search/performance";
import type { PerformanceQualification } from "@/lib/intelligence/types";
import type { ContentFormat, IndexedPostItem, ProfileRecord, TopicRecord } from "@/lib/supabase/types";

export interface PostDetailBundle {
  post: IndexedPostItem;
  snapshots: Array<{
    id: string;
    observed_at: string;
    impressions: number | null;
    likes: number | null;
    replies: number | null;
    reposts: number | null;
    quotes: number | null;
    bookmarks: number | null;
    engagement_total: number | null;
    is_correction_flagged: boolean;
  }>;
}

export async function getPostDetailById(idOrExternalId: string): Promise<PostDetailBundle | null> {
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) return null;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    idOrExternalId
  );

  let query = db
    .from("posts")
    .select(
      `
      id, external_id, author_external_id, text, content_format, post_type, language,
      published_at, canonical_url, provenance, has_media, media_types,
      latest_impressions, latest_likes, latest_replies, latest_reposts, latest_quotes,
      latest_bookmarks, latest_engagement, latest_metrics_observed_at,
      profiles!inner(id, external_id, username, display_name, profile_image_url, verified_type, followers_count, canonical_url, deletion_state, is_protected),
      scores(formula_version, computed_at, engagement_total, engagement_rate, follower_efficiency, outlier_score, outlier_metric_basis, outlier_comparison_mode, outlier_sample_size, outlier_confidence, velocity_per_hour, velocity_metric_basis, velocity_correction_flagged, acceleration_per_hour_sq, acceleration_correction_flagged, snapshot_count, missing_fields),
      post_topics(confidence, topics(slug, name))
    `
    )
    .eq("deletion_state", "active")
    .eq("profiles.deletion_state", "active")
    .eq("profiles.is_protected", false);

  query = isUuid
    ? query.eq("id", idOrExternalId)
    : query.eq("external_id", idOrExternalId);

  const { data: row } = await query.maybeSingle();
  if (!row) return null;

  const { data: snaps } = await db
    .from("post_metrics")
    .select(
      "id, observed_at, impressions, likes, replies, reposts, quotes, bookmarks, engagement_total, is_correction_flagged"
    )
    .eq("post_id", row.id)
    .order("observed_at", { ascending: true })
    .limit(100);

  const authorRaw = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as Record<
    string,
    unknown
  >;
  const scoreRaw = (Array.isArray(row.scores) ? row.scores[0] : row.scores) as
    | Record<string, unknown>
    | null;
  const ptArr = Array.isArray(row.post_topics) ? row.post_topics : [];

  const numOrNull = (v: unknown): number | null =>
    v === null || v === undefined ? null : Number(v);

  const performanceQualification = indexedPerformanceQualification(row, String(authorRaw.username));
  const post: IndexedPostItem = {
    id: String(row.id),
    external_id: String(row.external_id),
    text: String(row.text),
    content_format: row.content_format as ContentFormat,
    post_type: row.post_type as IndexedPostItem["post_type"],
    language: String(row.language),
    published_at: String(row.published_at),
    canonical_url: String(row.canonical_url),
    has_media: Boolean(row.has_media),
    media_types: Array.isArray(row.media_types) ? (row.media_types as string[]) : [],
    latest_impressions: numOrNull(row.latest_impressions),
    latest_likes: numOrNull(row.latest_likes),
    latest_replies: numOrNull(row.latest_replies),
    latest_reposts: numOrNull(row.latest_reposts),
    latest_quotes: numOrNull(row.latest_quotes),
    latest_bookmarks: numOrNull(row.latest_bookmarks),
    latest_engagement: numOrNull(row.latest_engagement),
    latest_metrics_observed_at: (row.latest_metrics_observed_at as string | null) ?? null,
    author: {
      id: String(authorRaw.id),
      external_id: String(authorRaw.external_id),
      username: String(authorRaw.username),
      display_name: (authorRaw.display_name as string | null) ?? null,
      profile_image_url: (authorRaw.profile_image_url as string | null) ?? null,
      verified_type: (authorRaw.verified_type as string | null) ?? null,
      followers_count: numOrNull(authorRaw.followers_count),
      canonical_url: String(authorRaw.canonical_url),
    },
    performanceQualification,
    score: applyIndexedOutlierEvidence(scoreRaw
      ? {
          formula_version: String(scoreRaw.formula_version),
          computed_at: String(scoreRaw.computed_at),
          engagement_total: numOrNull(scoreRaw.engagement_total),
          engagement_rate: numOrNull(scoreRaw.engagement_rate),
          follower_efficiency: numOrNull(scoreRaw.follower_efficiency),
          outlier_score: numOrNull(scoreRaw.outlier_score),
          outlier_metric_basis: scoreRaw.outlier_metric_basis as NonNullable<
            IndexedPostItem["score"]
          >["outlier_metric_basis"],
          outlier_comparison_mode: scoreRaw.outlier_comparison_mode as NonNullable<
            IndexedPostItem["score"]
          >["outlier_comparison_mode"],
          outlier_sample_size: Number(scoreRaw.outlier_sample_size ?? 0),
          outlier_confidence: scoreRaw.outlier_confidence as NonNullable<
            IndexedPostItem["score"]
          >["outlier_confidence"],
          velocity_per_hour: numOrNull(scoreRaw.velocity_per_hour),
          velocity_metric_basis:
            (scoreRaw.velocity_metric_basis as "views" | "engagement" | null) ?? null,
          velocity_correction_flagged: Boolean(scoreRaw.velocity_correction_flagged),
          acceleration_per_hour_sq: numOrNull(scoreRaw.acceleration_per_hour_sq),
          acceleration_correction_flagged: Boolean(scoreRaw.acceleration_correction_flagged),
          snapshot_count: Number(scoreRaw.snapshot_count ?? 0),
          missing_fields: Array.isArray(scoreRaw.missing_fields)
            ? (scoreRaw.missing_fields as string[])
            : [],
        }
      : null, performanceQualification),
    topics: ptArr
      .map((pt) => {
        const entry = pt as {
          confidence?: number;
          topics?: { slug?: string; name?: string } | Array<{ slug?: string; name?: string }>;
        };
        const t = Array.isArray(entry.topics) ? entry.topics[0] : entry.topics;
        if (!t?.slug || !t?.name) return null;
        return {
          slug: t.slug,
          name: t.name,
          confidence: Number(entry.confidence ?? 0.5),
        };
      })
      .filter((t): t is { slug: string; name: string; confidence: number } => t !== null),
  };

  return {
    post,
    snapshots: (snaps ?? []).map((s) => ({
      id: String(s.id),
      observed_at: String(s.observed_at),
      impressions: numOrNull(s.impressions),
      likes: numOrNull(s.likes),
      replies: numOrNull(s.replies),
      reposts: numOrNull(s.reposts),
      quotes: numOrNull(s.quotes),
      bookmarks: numOrNull(s.bookmarks),
      engagement_total: numOrNull(s.engagement_total),
      is_correction_flagged: Boolean(s.is_correction_flagged),
    })),
  };
}

export interface CreatorDetailBundle {
  profile: ProfileRecord;
  growth: CreatorGrowthSummary;
  grade: UsernameGradeReport;
  topPosts: IndexedPostItem[];
  recentPosts: IndexedPostItem[];
  formatBreakdown: Array<{ format: ContentFormat; count: number }>;
  followerHistory: Array<{ observed_at: string; followers_count: number | null }>;
}

export async function getCreatorDetailByUsername(
  username: string
): Promise<CreatorDetailBundle | null> {
  const clean = username.trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return null;

  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) return null;

  const { data: profile } = await db
    .from("profiles")
    .select(
      "id, platform_id, external_id, username, username_lower, display_name, bio, verified_type, profile_image_url, canonical_url, is_protected, deletion_state, followers_count, following_count, post_count, listed_count, account_created_at, last_observed_at"
    )
    .eq("username_lower", clean)
    .eq("deletion_state", "active")
    .eq("is_protected", false)
    .maybeSingle();

  if (!profile) return null;

  const [{ data: history }, topSearch, recentSearch] = await Promise.all([
    db
      .from("profile_metrics")
      .select("observed_at, followers_count")
      .eq("profile_id", profile.id)
      .order("observed_at", { ascending: true })
      .limit(90),
    executePostSearch({ author: profile.username, sortBy: "outlier_desc", limit: 25 }),
    executePostSearch({ author: profile.username, sortBy: "recent_desc", limit: 25 }),
  ]);

  const followerHistory = (history ?? []).map((h) => ({
    observed_at: String(h.observed_at),
    followers_count: h.followers_count === null ? null : Number(h.followers_count),
  }));

  const growth = computeCreatorGrowth(
    followerHistory.map((h) => ({
      observedAt: h.observed_at,
      followersCount: h.followers_count,
    }))
  );

  const uniquePostsMap = new Map<string, IndexedPostItem>();
  for (const p of [...topSearch.items, ...recentSearch.items]) {
    uniquePostsMap.set(p.id, p);
  }
  const allPosts = Array.from(uniquePostsMap.values());

  const grade = computeUsernameGrade({
    followersCount:
      profile.followers_count === null ? null : Number(profile.followers_count),
    posts: allPosts.map((p) => ({
      contentFormat: p.content_format,
      impressions: p.latest_impressions,
      engagement: p.latest_engagement,
      outlierScore: null,
    })),
  });

  const formatCounts = new Map<ContentFormat, number>();
  for (const p of allPosts) {
    formatCounts.set(p.content_format, (formatCounts.get(p.content_format) ?? 0) + 1);
  }

  return {
    profile: profile as ProfileRecord,
    growth,
    grade,
    topPosts: topSearch.items.slice(0, 12),
    recentPosts: recentSearch.items.slice(0, 12),
    formatBreakdown: Array.from(formatCounts.entries()).map(([format, count]) => ({
      format,
      count,
    })),
    followerHistory,
  };
}

export interface TopicDetailBundle {
  topic: TopicRecord;
  trend: TopicTrendEvaluation;
  currentPostsCount: number;
  previousPostsCount: number;
  currentCreatorsCount: number;
  previousCreatorsCount: number;
  topPosts: IndexedPostItem[];
}

export async function getTopicDetailBySlug(
  slug: string,
  windowHours = 24
): Promise<TopicDetailBundle | null> {
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) return null;

  const { data: topic } = await db
    .from("topics")
    .select(
      "id, slug, name, category, description, seed_tier, post_count_7d, creator_count_7d, trend_score, coverage_note"
    )
    .eq("slug", slug)
    .eq("active", true)
    .maybeSingle();

  if (!topic) return null;

  const [{ data: trendRows }, topPostsRes] = await Promise.all([
    db.rpc("get_topic_trends", { p_window_hours: windowHours, p_limit: 100 }),
    executePostSearch({
      topic: slug, sortBy: "outlier_desc", limit: 20,
      dateFrom: new Date(Date.now() - windowHours * 3_600_000).toISOString(),
    }),
  ]);

  const matchedRow = Array.isArray(trendRows)
    ? (trendRows as Array<Record<string, unknown>>).find((r) => r.slug === slug)
    : undefined;

  const currentPostsCount = Number(matchedRow?.current_posts ?? 0);
  const previousPostsCount = Number(matchedRow?.previous_posts ?? 0);
  const currentCreatorsCount = Number(matchedRow?.current_creators ?? 0);
  const previousCreatorsCount = Number(matchedRow?.previous_creators ?? 0);
  const currentEngagement = Number(matchedRow?.current_engagement ?? 0);
  const previousEngagement = Number(matchedRow?.previous_engagement ?? 0);

  const trend = computeTopicTrend({
    windowHours,
    currentPosts: currentPostsCount,
    previousPosts: previousPostsCount,
    currentCreators: currentCreatorsCount,
    previousCreators: previousCreatorsCount,
    currentEngagement,
    previousEngagement,
  });

  return {
    topic: topic as TopicRecord,
    trend,
    currentPostsCount,
    previousPostsCount,
    currentCreatorsCount,
    previousCreatorsCount,
    topPosts: topPostsRes.items,
  };
}

export interface LeaderboardEntry {
  profileId: string;
  username: string;
  displayName: string | null;
  profileImageUrl: string | null;
  followersCount: number | null;
  indexedPostsCount: number;
  bestOutlierScore: number | null;
  totalEngagement: number;
  canonicalUrl: string;
  bestPost: { url: string; proof: PerformanceQualification };
}

export async function getPublicNicheLeaderboard(
  topicSlug?: string,
  limit = 25
): Promise<{ entries: LeaderboardEntry[]; coverageCaveat: string }> {
  const search = await executePostSearch({
    topic: topicSlug ?? "",
    sortBy: "outlier_desc",
    exceptionalOnly: true,
    limit: 50,
  });

  const byAuthor = new Map<string, LeaderboardEntry>();
  for (const post of search.items) {
    const proof = post.performanceQualification;
    if (!proof) continue;
    const existing = byAuthor.get(post.author.id);
    const eng = post.latest_engagement ?? 0;
    const outlier = proof.comparator?.multiple ?? null;
    if (!existing) {
      byAuthor.set(post.author.id, {
        profileId: post.author.id,
        username: post.author.username,
        displayName: post.author.display_name,
        profileImageUrl: post.author.profile_image_url,
        followersCount: post.author.followers_count,
        indexedPostsCount: 1,
        bestOutlierScore: outlier,
        totalEngagement: eng,
        canonicalUrl: post.author.canonical_url,
        bestPost: { url: post.canonical_url, proof },
      });
    } else {
      existing.indexedPostsCount += 1;
      existing.totalEngagement += eng;
      if (
        outlier !== null &&
        (existing.bestOutlierScore === null || outlier > existing.bestOutlierScore)
      ) {
        existing.bestOutlierScore = outlier;
        existing.bestPost = { url: post.canonical_url, proof };
      }
    }
  }

  const entries = Array.from(byAuthor.values())
    .sort((a, b) => {
      const outlierDiff = (b.bestOutlierScore ?? -1) - (a.bestOutlierScore ?? -1);
      if (outlierDiff !== 0) return outlierDiff;
      return b.totalEngagement - a.totalEngagement;
    })
    .slice(0, limit);

  return {
    entries,
    coverageCaveat: search.coverageCaveat,
  };
}
