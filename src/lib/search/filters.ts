import { z } from "zod";
import { createServiceRoleClient, createServerSupabaseClient } from "@/lib/supabase/server";
import { getRuntimeCapabilities } from "@/lib/env";
import { decodeCursor, encodeCursor } from "@/lib/utils";
import { applyIndexedOutlierEvidence, indexedPerformanceQualification } from "@/lib/search/performance";
import type {
  ContentFormat,
  EmptyStateReason,
  IndexCoverageSummary,
  IndexedPostItem,
  PlatformSlug,
  PostScoreRecord,
  PostType,
  TopicRecord,
} from "@/lib/supabase/types";

export const SORT_OPTIONS = [
  "outlier_desc",
  "velocity_desc",
  "acceleration_desc",
  "engagement_desc",
  "views_desc",
  "likes_desc",
  "recent_desc",
] as const;

export type SearchSortBy = (typeof SORT_OPTIONS)[number];

const optionalNonNegativeInt = z
  .union([z.number(), z.string()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n) || n < 0) return undefined;
    return Math.floor(n);
  });

const optionalNumber = z
  .union([z.number(), z.string()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const n = typeof val === "number" ? val : Number(val);
    return Number.isFinite(n) ? n : undefined;
  });

export const SearchFiltersSchema = z.object({
  q: z
    .string()
    .max(200)
    .optional()
    .default("")
    .transform((s) => sanitizeSearchKeyword(s)),
  platform: z
    .enum(["x", "facebook", "instagram", "tiktok", "youtube"])
    .optional()
    .default("x"),
  topic: z
    .string()
    .max(80)
    .regex(/^[a-z0-9-]*$/)
    .optional()
    .default(""),
  author: z
    .string()
    .max(30)
    .optional()
    .default("")
    .transform((s) => s.replace(/^@+/, "").replace(/[^A-Za-z0-9_]/g, "")),
  dateFrom: z.string().datetime({ offset: true }).optional().or(z.literal("")),
  dateTo: z.string().datetime({ offset: true }).optional().or(z.literal("")),
  language: z.enum(["en"]).optional().default("en"),
  contentFormat: z
    .enum(["text", "image", "video", "link", "thread", "poll", "quote", "other", ""])
    .optional()
    .default(""),
  postType: z
    .enum(["original", "reply", "quote", "repost", ""])
    .optional()
    .default(""),
  minFollowers: optionalNonNegativeInt,
  maxFollowers: optionalNonNegativeInt,
  minViews: optionalNonNegativeInt,
  minLikes: optionalNonNegativeInt,
  minReplies: optionalNonNegativeInt,
  minReposts: optionalNonNegativeInt,
  minBookmarks: optionalNonNegativeInt,
  minEngagement: optionalNonNegativeInt,
  minOutlier: optionalNumber,
  exceptionalOnly: z.union([z.boolean(), z.enum(["true", "false"])]).optional()
    .transform((value) => value === true || value === "true"),
  minVelocity: optionalNumber,
  minAcceleration: optionalNumber,
  sortBy: z.enum(SORT_OPTIONS).optional().default("recent_desc"),
  limit: z
    .union([z.number(), z.string()])
    .optional()
    .default(20)
    .transform((val) => {
      const n = typeof val === "number" ? val : Number(val);
      if (!Number.isFinite(n)) return 20;
      return Math.max(1, Math.min(50, Math.floor(n)));
    }),
  cursor: z.string().max(400).optional(),
});

export type SearchFilters = z.infer<typeof SearchFiltersSchema>;

/** Strips dangerous control chars and PostgREST filter injection punctuation from user keyword input */
export function sanitizeSearchKeyword(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[;'"`\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export interface SearchExecutionResult {
  items: IndexedPostItem[];
  nextCursor: string | null;
  totalMatchedEstimate: number;
  emptyReason: EmptyStateReason;
  emptyMessage: string | null;
  coverageCaveat: string;
  appliedFilters: SearchFilters;
  collectionEnabled: boolean;
}

export async function getSystemCollectionState(): Promise<{
  collectionEnabled: boolean;
  emergencyStop: boolean;
  rightsVerified: boolean;
  supabaseReachable: boolean;
}> {
  const caps = getRuntimeCapabilities();
  const db = createServiceRoleClient();
  if (!db) {
    return {
      collectionEnabled: false,
      emergencyStop: false,
      rightsVerified: false,
      supabaseReachable: false,
    };
  }

  const { data, error } = await db
    .from("system_settings")
    .select("key, value")
    .in("key", ["collection_enabled", "emergency_stop", "rights_verified"]);

  if (error || !data) {
    return {
      collectionEnabled: false,
      emergencyStop: false,
      rightsVerified: false,
      supabaseReachable: false,
    };
  }

  const map = new Map(
    data.map((row) => [row.key as string, row.value as Record<string, unknown>])
  );
  const emergencyStop = Boolean(map.get("emergency_stop")?.enabled);
  const rightsVerified = Boolean(map.get("rights_verified")?.verified);
  const dbEnabled = Boolean(map.get("collection_enabled")?.enabled);

  return {
    collectionEnabled: caps.collectionEnvEnabled && dbEnabled && !emergencyStop && rightsVerified,
    emergencyStop,
    rightsVerified,
    supabaseReachable: true,
  };
}

export async function getIndexCoverage(): Promise<IndexCoverageSummary> {
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) {
    return {
      active_posts: 0,
      active_creators: 0,
      posts_last_24h: 0,
      posts_last_7d: 0,
      last_post_ingested_at: null,
      last_metric_observed_at: null,
    };
  }

  const { data, error } = await db.rpc("get_index_coverage_summary");
  if (error || !data || !Array.isArray(data) || data.length === 0) {
    return {
      active_posts: 0,
      active_creators: 0,
      posts_last_24h: 0,
      posts_last_7d: 0,
      last_post_ingested_at: null,
      last_metric_observed_at: null,
    };
  }

  const row = data[0] as Record<string, unknown>;
  return {
    active_posts: Number(row.active_posts ?? 0),
    active_creators: Number(row.active_creators ?? 0),
    posts_last_24h: Number(row.posts_last_24h ?? 0),
    posts_last_7d: Number(row.posts_last_7d ?? 0),
    last_post_ingested_at: (row.last_post_ingested_at as string | null) ?? null,
    last_metric_observed_at: (row.last_metric_observed_at as string | null) ?? null,
  };
}

function mapRawPostRow(row: Record<string, unknown>): IndexedPostItem {
  const authorRaw = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as
    | Record<string, unknown>
    | undefined;
  const scoresArr = Array.isArray(row.scores)
    ? (row.scores as Record<string, unknown>[])
    : row.scores
      ? [row.scores as Record<string, unknown>]
      : [];
  const scoreRaw = scoresArr[0] ?? null;

  const postTopicsArr = Array.isArray(row.post_topics)
    ? (row.post_topics as Array<{
        confidence?: number;
        topics?: { slug?: string; name?: string } | Array<{ slug?: string; name?: string }>;
      }>)
    : [];

  const performanceQualification = indexedPerformanceQualification(row, String(authorRaw?.username ?? ""));
  const topics = postTopicsArr
    .map((pt) => {
      const t = Array.isArray(pt.topics) ? pt.topics[0] : pt.topics;
      if (!t?.slug || !t?.name) return null;
      return {
        slug: t.slug,
        name: t.name,
        confidence: Number(pt.confidence ?? 0.5),
      };
    })
    .filter((t): t is { slug: string; name: string; confidence: number } => t !== null);

  const score: PostScoreRecord | null = scoreRaw
    ? {
        formula_version: String(scoreRaw.formula_version ?? "v1.0.0"),
        computed_at: String(scoreRaw.computed_at ?? ""),
        engagement_total:
          scoreRaw.engagement_total === null || scoreRaw.engagement_total === undefined
            ? null
            : Number(scoreRaw.engagement_total),
        engagement_rate:
          scoreRaw.engagement_rate === null || scoreRaw.engagement_rate === undefined
            ? null
            : Number(scoreRaw.engagement_rate),
        follower_efficiency:
          scoreRaw.follower_efficiency === null || scoreRaw.follower_efficiency === undefined
            ? null
            : Number(scoreRaw.follower_efficiency),
        outlier_score:
          scoreRaw.outlier_score === null || scoreRaw.outlier_score === undefined
            ? null
            : Number(scoreRaw.outlier_score),
        outlier_metric_basis:
          (scoreRaw.outlier_metric_basis as PostScoreRecord["outlier_metric_basis"]) ??
          "unavailable",
        outlier_comparison_mode:
          (scoreRaw.outlier_comparison_mode as PostScoreRecord["outlier_comparison_mode"]) ??
          "insufficient_data",
        outlier_sample_size: Number(scoreRaw.outlier_sample_size ?? 0),
        outlier_confidence:
          (scoreRaw.outlier_confidence as PostScoreRecord["outlier_confidence"]) ??
          "insufficient",
        velocity_per_hour:
          scoreRaw.velocity_per_hour === null || scoreRaw.velocity_per_hour === undefined
            ? null
            : Number(scoreRaw.velocity_per_hour),
        velocity_metric_basis:
          (scoreRaw.velocity_metric_basis as PostScoreRecord["velocity_metric_basis"]) ?? null,
        velocity_correction_flagged: Boolean(scoreRaw.velocity_correction_flagged),
        acceleration_per_hour_sq:
          scoreRaw.acceleration_per_hour_sq === null ||
          scoreRaw.acceleration_per_hour_sq === undefined
            ? null
            : Number(scoreRaw.acceleration_per_hour_sq),
        acceleration_correction_flagged: Boolean(scoreRaw.acceleration_correction_flagged),
        snapshot_count: Number(scoreRaw.snapshot_count ?? 0),
        missing_fields: Array.isArray(scoreRaw.missing_fields)
          ? (scoreRaw.missing_fields as string[])
          : [],
      }
    : null;

  const numOrNull = (val: unknown): number | null =>
    val === null || val === undefined ? null : Number(val);

  return {
    id: String(row.id),
    external_id: String(row.external_id),
    text: String(row.text),
    content_format: (row.content_format as ContentFormat) ?? "text",
    post_type: (row.post_type as PostType) ?? "original",
    language: String(row.language ?? "en"),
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
      id: String(authorRaw?.id ?? ""),
      external_id: String(authorRaw?.external_id ?? row.author_external_id ?? ""),
      username: String(authorRaw?.username ?? "unknown"),
      display_name: (authorRaw?.display_name as string | null) ?? null,
      profile_image_url: (authorRaw?.profile_image_url as string | null) ?? null,
      verified_type: (authorRaw?.verified_type as string | null) ?? null,
      followers_count: numOrNull(authorRaw?.followers_count),
      canonical_url: String(authorRaw?.canonical_url ?? "https://x.com"),
    },
    score: applyIndexedOutlierEvidence(score, performanceQualification),
    performanceQualification,
    topics,
  };
}

export async function executePostSearch(
  rawInput: Record<string, unknown>
): Promise<SearchExecutionResult> {
  const parsed = SearchFiltersSchema.safeParse(rawInput);
  const filters: SearchFilters = parsed.success
    ? parsed.data
    : SearchFiltersSchema.parse({});

  const requiresExceptionalPerformance = filters.exceptionalOnly || filters.sortBy === "outlier_desc" || filters.minOutlier !== undefined;
  const coverageCaveat = requiresExceptionalPerformance
    ? "Results show qualified posts from Legiit Intelligence’s sampled English X index."
    : "Results reflect Legiit Intelligence’s sampled English X index.";

  if (filters.platform !== "x") {
    return {
      items: [],
      nextCursor: null,
      totalMatchedEstimate: 0,
      emptyReason: "platform_in_development",
      emptyMessage: `${filters.platform.charAt(0).toUpperCase() + filters.platform.slice(1)} integration is currently In Development. Only X (powered by xAI Grok x_search) is live at launch.`,
      coverageCaveat,
      appliedFilters: filters,
      collectionEnabled: false,
    };
  }

  const caps = getRuntimeCapabilities();
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) {
    return {
      items: [],
      nextCursor: null,
      totalMatchedEstimate: 0,
      emptyReason: "provider_unconfigured",
      emptyMessage:
        "Database connection is not configured yet. Connect Supabase and apply migrations to query real indexed X posts.",
      coverageCaveat,
      appliedFilters: filters,
      collectionEnabled: false,
    };
  }

  const state = await getSystemCollectionState();
  const coverage = await getIndexCoverage();

  // Resolve topic_id if filtering by topic slug
  let topicPostIds: string[] | null = null;
  if (filters.topic) {
    const { data: topicRow } = await db
      .from("topics")
      .select("id")
      .eq("slug", filters.topic)
      .maybeSingle();

    if (!topicRow) {
      return {
        items: [],
        nextCursor: null,
        totalMatchedEstimate: 0,
        emptyReason: "no_matches",
        emptyMessage: `Topic "${filters.topic}" was not found.`,
        coverageCaveat,
        appliedFilters: filters,
        collectionEnabled: state.collectionEnabled,
      };
    }

    const { data: ptRows } = await db
      .from("post_topics")
      .select("post_id")
      .eq("topic_id", topicRow.id)
      .limit(500);

    topicPostIds = (ptRows ?? []).map((r) => String(r.post_id));
    if (topicPostIds.length === 0) {
      return {
        items: [],
        nextCursor: null,
        totalMatchedEstimate: 0,
        emptyReason:
          coverage.active_posts === 0 ? "pending_collection" : "insufficient_coverage",
        emptyMessage:
          coverage.active_posts === 0
            ? "No posts have been collected yet. Enable xAI Grok x_search collection in Admin once XAI_API_KEY and rights are verified."
            : "No indexed English posts have been classified under this topic yet.",
        coverageCaveat,
        appliedFilters: filters,
        collectionEnabled: state.collectionEnabled,
      };
    }
  }

  // Resolve author profile filter if provided
  let authorProfileId: string | null = null;
  if (filters.author) {
    const { data: prof } = await db
      .from("profiles")
      .select("id")
      .eq("username_lower", filters.author.toLowerCase())
      .eq("deletion_state", "active")
      .eq("is_protected", false)
      .maybeSingle();

    if (!prof) {
      return {
        items: [],
        nextCursor: null,
        totalMatchedEstimate: 0,
        emptyReason:
          coverage.active_posts === 0 ? "pending_collection" : "insufficient_coverage",
        emptyMessage: `Creator @${filters.author} is not in the public English index yet. Grade them directly or submit a creator request to trigger xAI Grok x_search indexing.`,
        coverageCaveat,
        appliedFilters: filters,
        collectionEnabled: state.collectionEnabled,
      };
    }
    authorProfileId = String(prof.id);
  }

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
    `,
      { count: "estimated" }
    )
    .eq("deletion_state", "active")
    .eq("language", "en")
    .eq("profiles.deletion_state", "active")
    .eq("profiles.is_protected", false);

  if (requiresExceptionalPerformance) {
    query = query.eq("provenance->performanceQualification->>version", "1");
  }
  if (filters.q) {
    query = query.textSearch("search_vector", filters.q, {
      type: "websearch",
      config: "english",
    });
  }
  if (topicPostIds) {
    query = query.in("id", topicPostIds);
  }
  if (authorProfileId) {
    query = query.eq("author_profile_id", authorProfileId);
  }
  if (filters.dateFrom) {
    query = query.gte("published_at", filters.dateFrom);
  }
  if (filters.dateTo) {
    query = query.lte("published_at", filters.dateTo);
  }
  if (filters.contentFormat) {
    query = query.eq("content_format", filters.contentFormat);
  }
  if (filters.postType) {
    query = query.eq("post_type", filters.postType);
  }
  if (filters.minFollowers !== undefined) {
    query = query.gte("profiles.followers_count", filters.minFollowers);
  }
  if (filters.maxFollowers !== undefined) {
    query = query.lte("profiles.followers_count", filters.maxFollowers);
  }
  if (filters.minViews !== undefined) {
    query = query.gte("latest_impressions", filters.minViews);
  }
  if (filters.minLikes !== undefined) {
    query = query.gte("latest_likes", filters.minLikes);
  }
  if (filters.minReplies !== undefined) {
    query = query.gte("latest_replies", filters.minReplies);
  }
  if (filters.minReposts !== undefined) {
    query = query.gte("latest_reposts", filters.minReposts);
  }
  if (filters.minBookmarks !== undefined) {
    query = query.gte("latest_bookmarks", filters.minBookmarks);
  }
  if (filters.minEngagement !== undefined) {
    query = query.gte("latest_engagement", filters.minEngagement);
  }

  // Cursor pagination for primary post-level sorts
  const cursor = decodeCursor(filters.cursor);
  if (cursor && filters.sortBy === "recent_desc") {
    query = query.lt("published_at", cursor.publishedAt);
  }

  // Fetch slightly larger window when score-based filter/sort is applied in memory on joined scores
  const needsScoreSortOrFilter =
    filters.minOutlier !== undefined ||
    filters.minVelocity !== undefined ||
    filters.minAcceleration !== undefined ||
    filters.sortBy === "outlier_desc" ||
    filters.sortBy === "velocity_desc" ||
    filters.sortBy === "acceleration_desc";

  if (filters.sortBy === "engagement_desc") {
    query = query.order("latest_engagement", { ascending: false, nullsFirst: false });
  } else if (filters.sortBy === "views_desc") {
    query = query.order("latest_impressions", { ascending: false, nullsFirst: false });
  } else if (filters.sortBy === "likes_desc") {
    query = query.order("latest_likes", { ascending: false, nullsFirst: false });
  } else {
    query = query.order("published_at", { ascending: false });
  }
  query = query.order("id", { ascending: false });

  const fetchLimit = needsScoreSortOrFilter ? Math.min(200, filters.limit * 4) : filters.limit + 1;
  query = query.limit(fetchLimit);

  const { data, error, count } = await query;
  if (error) {
    return {
      items: [],
      nextCursor: null,
      totalMatchedEstimate: 0,
      emptyReason: "provider_failure",
      emptyMessage: "Search query failed against the database index. Please try again.",
      coverageCaveat,
      appliedFilters: filters,
      collectionEnabled: state.collectionEnabled,
    };
  }

  let mapped = (data ?? []).map((r) => mapRawPostRow(r as Record<string, unknown>));
  if (requiresExceptionalPerformance) {
    mapped = mapped.filter((item) => item.performanceQualification);
  }

  if (filters.minOutlier !== undefined) {
    mapped = mapped.filter(
      (item) =>
        item.performanceQualification?.comparator !== undefined &&
        item.performanceQualification.comparator.multiple >= filters.minOutlier!
    );
  }
  if (filters.minVelocity !== undefined) {
    mapped = mapped.filter(
      (item) =>
        item.score?.velocity_per_hour !== null &&
        item.score?.velocity_per_hour !== undefined &&
        item.score.velocity_per_hour >= filters.minVelocity!
    );
  }
  if (filters.minAcceleration !== undefined) {
    mapped = mapped.filter(
      (item) =>
        item.score?.acceleration_per_hour_sq !== null &&
        item.score?.acceleration_per_hour_sq !== undefined &&
        item.score.acceleration_per_hour_sq >= filters.minAcceleration!
    );
  }

  if (filters.sortBy === "outlier_desc") {
    mapped.sort((a, b) =>
      (b.performanceQualification?.comparator?.multiple ?? -1) -
        (a.performanceQualification?.comparator?.multiple ?? -1)
    );
  } else if (filters.sortBy === "velocity_desc") {
    mapped.sort(
      (a, b) =>
        (b.score?.velocity_per_hour ?? Number.NEGATIVE_INFINITY) -
        (a.score?.velocity_per_hour ?? Number.NEGATIVE_INFINITY)
    );
  } else if (filters.sortBy === "acceleration_desc") {
    mapped.sort(
      (a, b) =>
        (b.score?.acceleration_per_hour_sq ?? Number.NEGATIVE_INFINITY) -
        (a.score?.acceleration_per_hour_sq ?? Number.NEGATIVE_INFINITY)
    );
  }

  if (cursor && filters.sortBy !== "recent_desc") {
    const idx = mapped.findIndex((m) => m.id === cursor.id);
    if (idx >= 0) {
      mapped = mapped.slice(idx + 1);
    }
  }

  const hasMore = mapped.length > filters.limit;
  const pageItems = hasMore ? mapped.slice(0, filters.limit) : mapped;
  const lastItem = pageItems[pageItems.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor({
          sortValue:
            filters.sortBy === "outlier_desc"
              ? (lastItem.performanceQualification?.comparator?.multiple ?? null)
              : filters.sortBy === "engagement_desc"
                ? lastItem.latest_engagement
                : lastItem.published_at,
          publishedAt: lastItem.published_at,
          id: lastItem.id,
        })
      : null;

  if (pageItems.length === 0) {
    let emptyReason: EmptyStateReason = "no_matches";
    let emptyMessage =
      "No indexed English posts match these exact filters. Try broadening your date range, metrics, or keywords.";

    if (coverage.active_posts === 0) {
      if (!caps.dataProviderConfigured) {
        emptyReason = "provider_unconfigured";
        emptyMessage =
          "Data provider credentials have not been configured yet. Once connected and enabled by the owner, real English X posts will appear here.";
      } else {
        emptyReason = "pending_collection";
        emptyMessage = state.collectionEnabled
          ? "Autonomous X discovery is enabled and awaiting the next scheduled collection cycle."
          : "Collection is currently paused pending owner rights verification and collection activation in Admin.";
      }
    } else if (coverage.active_posts < 250 && filters.q) {
      emptyReason = "insufficient_coverage";
      emptyMessage = `No matches yet across ${coverage.active_posts.toLocaleString("en-US")} indexed English posts. Index coverage is still expanding as autonomous discovery runs.`;
    }

    return {
      items: [],
      nextCursor: null,
      totalMatchedEstimate: 0,
      emptyReason,
      emptyMessage,
      coverageCaveat,
      appliedFilters: filters,
      collectionEnabled: state.collectionEnabled,
    };
  }

  return {
    items: pageItems,
    nextCursor,
    totalMatchedEstimate: requiresExceptionalPerformance ? mapped.length : count ?? pageItems.length,
    emptyReason: "ok",
    emptyMessage: null,
    coverageCaveat,
    appliedFilters: filters,
    collectionEnabled: state.collectionEnabled,
  };
}

export async function getTopicsCatalog(category?: string): Promise<TopicRecord[]> {
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (!db) return [];

  let query = db
    .from("topics")
    .select(
      "id, slug, name, category, description, seed_tier, post_count_7d, creator_count_7d, trend_score, coverage_note"
    )
    .eq("active", true)
    .order("post_count_7d", { ascending: false })
    .order("name", { ascending: true });

  if (category) {
    query = query.eq("category", category);
  }

  const { data } = await query;
  return (data ?? []) as TopicRecord[];
}

export async function getPlatformRoadmap(): Promise<
  Array<{
    slug: PlatformSlug;
    name: string;
    status: "active" | "in_development";
    enabled: boolean;
  }>
> {
  const db = createServiceRoleClient() ?? (await createServerSupabaseClient());
  if (db) {
    const { data } = await db
      .from("platforms")
      .select("slug, name, status, enabled")
      .order("slug");
    if (data && data.length > 0) {
      return data as Array<{
        slug: PlatformSlug;
        name: string;
        status: "active" | "in_development";
        enabled: boolean;
      }>;
    }
  }
  return [
    { slug: "x", name: "X (Twitter)", status: "active", enabled: true },
    { slug: "facebook", name: "Facebook", status: "in_development", enabled: false },
    { slug: "instagram", name: "Instagram", status: "in_development", enabled: false },
    { slug: "tiktok", name: "TikTok", status: "in_development", enabled: false },
    { slug: "youtube", name: "YouTube", status: "in_development", enabled: false },
  ];
}
