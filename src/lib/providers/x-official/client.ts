import type { ContentFormat, PostType } from "@/lib/supabase/types";
import { buildCanonicalXPostUrl, buildCanonicalXProfileUrl } from "@/lib/utils";
import {
  ProviderError,
  ProviderNotConfiguredError,
  type NormalizedPost,
  type NormalizedProfile,
  type ProviderActualUsageReport,
  type ProviderBatchPostsResult,
  type ProviderMentionsResult,
  type ProviderProfileLookupResult,
  type ProviderRateLimitInfo,
  type ProviderSearchOptions,
  type ProviderSearchResult,
  type ProviderTimelineResult,
  type ProviderUsageEvent,
  type SocialDataProvider,
} from "@/lib/providers/types";

export const X_API_V2_BASE_URL = "https://api.x.com/2";

// Pay-per-use estimated reference rates (owner manages actual spending in X Console)
export const X_ESTIMATED_POST_READ_USD = 0.005;
export const X_ESTIMATED_USER_READ_USD = 0.01;

const TWEET_FIELDS = [
  "created_at",
  "public_metrics",
  "lang",
  "author_id",
  "conversation_id",
  "referenced_tweets",
  "entities",
  "attachments",
].join(",");

const USER_FIELDS = [
  "created_at",
  "description",
  "public_metrics",
  "profile_image_url",
  "protected",
  "verified",
  "verified_type",
  "username",
  "name",
].join(",");

const MEDIA_FIELDS = "type";
const EXPANSIONS = "author_id,attachments.media_keys";

export interface RawXUser {
  id: string;
  username: string;
  name?: string;
  description?: string;
  verified?: boolean;
  verified_type?: string;
  profile_image_url?: string;
  protected?: boolean;
  created_at?: string;
  public_metrics?: {
    followers_count?: number;
    following_count?: number;
    tweet_count?: number;
    post_count?: number;
    listed_count?: number;
  };
}

export interface RawXMedia {
  media_key: string;
  type: "photo" | "video" | "animated_gif" | string;
}

export interface RawXTweet {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  lang?: string;
  conversation_id?: string;
  referenced_tweets?: Array<{
    type: "replied_to" | "quoted" | "retweeted";
    id: string;
  }>;
  attachments?: {
    media_keys?: string[];
    poll_ids?: string[];
  };
  entities?: {
    hashtags?: Array<{ tag: string }>;
    mentions?: Array<{ username: string }>;
    urls?: Array<{ expanded_url?: string; url?: string }>;
  };
  public_metrics?: {
    retweet_count?: number;
    repost_count?: number;
    reply_count?: number;
    like_count?: number;
    quote_count?: number;
    bookmark_count?: number;
    impression_count?: number;
  };
  non_public_metrics?: {
    impression_count?: number;
    url_link_clicks?: number;
    user_profile_clicks?: number;
  };
  organic_metrics?: {
    impression_count?: number;
    like_count?: number;
    reply_count?: number;
    retweet_count?: number;
    url_link_clicks?: number;
    user_profile_clicks?: number;
  };
}

interface RawXResponse<T> {
  data?: T;
  includes?: {
    users?: RawXUser[];
    media?: RawXMedia[];
  };
  meta?: {
    newest_id?: string;
    oldest_id?: string;
    result_count?: number;
    next_token?: string;
  };
  errors?: Array<{
    resource_id?: string;
    value?: string;
    title?: string;
    detail?: string;
    type?: string;
  }>;
  title?: string;
  detail?: string;
  retry_after?: number;
}

export function parseXRateLimitHeaders(headers: Headers): ProviderRateLimitInfo {
  const toInt = (val: string | null): number | null => {
    if (!val) return null;
    const n = Number.parseInt(val, 10);
    return Number.isFinite(n) ? n : null;
  };

  const resetUnix = toInt(headers.get("x-rate-limit-reset"));
  return {
    limit: toInt(headers.get("x-rate-limit-limit")),
    remaining: toInt(headers.get("x-rate-limit-remaining")),
    resetAtIso: resetUnix ? new Date(resetUnix * 1000).toISOString() : null,
    retryAfterSeconds: toInt(headers.get("retry-after")),
  };
}

export function ensureEnglishQuery(rawQuery: string, maxLength = 512): string {
  const trimmed = rawQuery.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    throw new ProviderError({
      message: "Search query must include at least one standalone keyword or operator.",
      status: 400,
      code: "INVALID_QUERY",
      retryable: false,
    });
  }
  const hasLang = /\blang:[a-zA-Z-]+\b/.test(trimmed);
  const withLang = hasLang ? trimmed.replace(/\blang:[a-zA-Z-]+\b/g, "lang:en") : `${trimmed} lang:en`;
  if (withLang.length > maxLength) {
    throw new ProviderError({
      message: `X API v2 query exceeds maximum length of ${maxLength} characters.`,
      status: 400,
      code: "QUERY_TOO_LONG",
      retryable: false,
    });
  }
  return withLang;
}

export function normalizeXProfile(
  raw: RawXUser,
  endpoint: string,
  fetchedAt: string
): NormalizedProfile {
  const pm = raw.public_metrics;
  const toNullableCount = (v: number | undefined): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

  return {
    platformSlug: "x",
    externalId: String(raw.id),
    username: raw.username,
    displayName: raw.name ?? null,
    bio: raw.description ?? null,
    verifiedType: raw.verified_type ?? (raw.verified ? "verified" : null),
    profileImageUrl: raw.profile_image_url ?? null,
    canonicalUrl: buildCanonicalXProfileUrl(raw.username),
    isProtected: Boolean(raw.protected),
    followersCount: toNullableCount(pm?.followers_count),
    followingCount: toNullableCount(pm?.following_count),
    postCount: toNullableCount(pm?.post_count ?? pm?.tweet_count),
    listedCount: toNullableCount(pm?.listed_count),
    accountCreatedAt: raw.created_at ?? null,
    observedAt: fetchedAt,
    provenance: {
      provider: "x_official",
      endpoint,
      fetchedAt,
    },
  };
}

export function classifyPostType(raw: RawXTweet): {
  postType: PostType;
  referencedPostExternalId: string | null;
} {
  const refs = raw.referenced_tweets ?? [];
  const retweet = refs.find((r) => r.type === "retweeted");
  if (retweet) return { postType: "repost", referencedPostExternalId: retweet.id };
  const quote = refs.find((r) => r.type === "quoted");
  if (quote) return { postType: "quote", referencedPostExternalId: quote.id };
  const reply = refs.find((r) => r.type === "replied_to");
  if (reply) return { postType: "reply", referencedPostExternalId: reply.id };
  return { postType: "original", referencedPostExternalId: null };
}

export function classifyContentFormat(
  raw: RawXTweet,
  mediaMap: Map<string, RawXMedia>,
  postType: PostType
): { contentFormat: ContentFormat; hasMedia: boolean; mediaTypes: string[] } {
  const mediaKeys = raw.attachments?.media_keys ?? [];
  const mediaTypes = mediaKeys
    .map((k) => mediaMap.get(k)?.type)
    .filter((t): t is string => Boolean(t));
  const hasMedia = mediaTypes.length > 0;

  if (raw.attachments?.poll_ids && raw.attachments.poll_ids.length > 0) {
    return { contentFormat: "poll", hasMedia, mediaTypes };
  }
  if (mediaTypes.includes("video") || mediaTypes.includes("animated_gif")) {
    return { contentFormat: "video", hasMedia, mediaTypes };
  }
  if (mediaTypes.includes("photo")) {
    return { contentFormat: "image", hasMedia, mediaTypes };
  }
  if (postType === "quote") {
    return { contentFormat: "quote", hasMedia, mediaTypes };
  }
  if (
    raw.conversation_id &&
    raw.conversation_id !== raw.id &&
    postType === "reply"
  ) {
    return { contentFormat: "thread", hasMedia, mediaTypes };
  }
  const externalUrls = (raw.entities?.urls ?? [])
    .map((u) => u.expanded_url ?? u.url ?? "")
    .filter((u) => u && !u.includes("x.com/") && !u.includes("twitter.com/"));
  if (externalUrls.length > 0) {
    return { contentFormat: "link", hasMedia, mediaTypes };
  }
  return { contentFormat: "text", hasMedia, mediaTypes };
}

export function normalizeXTweet(
  raw: RawXTweet,
  userMap: Map<string, RawXUser>,
  mediaMap: Map<string, RawXMedia>,
  endpoint: string,
  fetchedAt: string
): NormalizedPost | null {
  // Enforce English-only ingestion strictly
  const lang = (raw.lang ?? "").toLowerCase();
  if (lang !== "en") {
    return null;
  }

  const authorId = raw.author_id ?? "";
  const author = userMap.get(authorId);
  const authorUsername = author?.username ?? "i";

  const { postType, referencedPostExternalId } = classifyPostType(raw);
  const { contentFormat, hasMedia, mediaTypes } = classifyContentFormat(
    raw,
    mediaMap,
    postType
  );

  const pm = raw.public_metrics;
  const toNullable = (v: number | undefined): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

  const rawMetricKeys = pm ? Object.keys(pm) : [];

  return {
    platformSlug: "x",
    externalId: String(raw.id),
    authorExternalId: String(authorId),
    authorUsername,
    text: raw.text,
    contentFormat,
    postType,
    language: "en",
    publishedAt: raw.created_at ?? fetchedAt,
    conversationId: raw.conversation_id ?? null,
    referencedPostExternalId,
    canonicalUrl: buildCanonicalXPostUrl(authorUsername, raw.id),
    hasMedia,
    mediaTypes,
    entities: {
      hashtags: (raw.entities?.hashtags ?? []).map((h) => h.tag),
      mentions: (raw.entities?.mentions ?? []).map((m) => m.username),
      urls: (raw.entities?.urls ?? [])
        .map((u) => u.expanded_url ?? u.url ?? "")
        .filter(Boolean),
    },
    metrics: {
      observedAt: fetchedAt,
      impressions: toNullable(pm?.impression_count),
      likes: toNullable(pm?.like_count),
      replies: toNullable(pm?.reply_count),
      reposts: toNullable(pm?.repost_count ?? pm?.retweet_count),
      quotes: toNullable(pm?.quote_count),
      bookmarks: toNullable(pm?.bookmark_count),
      rawMetricKeys,
    },
    provenance: {
      provider: "x_official",
      endpoint,
      fetchedAt,
    },
  };
}

export class XOfficialProvider implements SocialDataProvider {
  public readonly providerKey = "x_official";
  public readonly platformSlug = "x" as const;

  private readonly bearerToken: string;
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;

  constructor(params: {
    bearerToken: string;
    fetchFn?: typeof fetch;
    baseUrl?: string;
  }) {
    if (!params.bearerToken || params.bearerToken.trim().length < 20) {
      throw new ProviderNotConfiguredError(
        "Official X API v2 bearer token (X_BEARER_TOKEN) is missing or invalid."
      );
    }
    this.bearerToken = params.bearerToken.trim();
    this.fetchFn = params.fetchFn ?? fetch;
    this.baseUrl = (params.baseUrl ?? X_API_V2_BASE_URL).replace(/\/$/, "");
  }

  private async requestJson<T>(
    path: string,
    query: Record<string, string | number | undefined>,
    operation: string,
    overrideBearer?: string
  ): Promise<{
    body: RawXResponse<T>;
    rateLimit: ProviderRateLimitInfo;
    httpStatus: number;
    latencyMs: number;
  }> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }

    const started = Date.now();
    const res = await this.fetchFn(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${overrideBearer ?? this.bearerToken}`,
        Accept: "application/json",
        "User-Agent": "LegiitIntelligence/1.0 (+https://legiit.com)",
      },
      cache: "no-store",
    });
    const latencyMs = Date.now() - started;
    const rateLimit = parseXRateLimitHeaders(res.headers);

    let body: RawXResponse<T> = {};
    try {
      body = (await res.json()) as RawXResponse<T>;
    } catch {
      body = {};
    }

    if (res.status === 429) {
      const retryAfter =
        rateLimit.retryAfterSeconds ??
        (typeof body.retry_after === "number" ? body.retry_after : 60);
      throw new ProviderError({
        message: body.detail ?? `X API v2 rate limit exceeded on ${operation}.`,
        status: 429,
        code: "RATE_LIMITED",
        retryable: true,
        rateLimit: { ...rateLimit, retryAfterSeconds: retryAfter },
      });
    }

    if (res.status === 402) {
      throw new ProviderError({
        message:
          body.detail ??
          "X API v2 pay-per-use credit balance exhausted (HTTP 402). Top up credits in X Developer Console.",
        status: 402,
        code: "CREDITS_EXHAUSTED",
        retryable: false,
        rateLimit,
      });
    }

    if (res.status === 401 || res.status === 403) {
      throw new ProviderError({
        message:
          body.detail ??
          `X API v2 authorization or entitlement error (${res.status}) on ${path}.`,
        status: res.status,
        code: res.status === 401 ? "UNAUTHORIZED" : "ENTITLEMENT_DENIED",
        retryable: false,
        rateLimit,
      });
    }

    if (!res.ok) {
      throw new ProviderError({
        message: body.detail ?? `X API v2 returned HTTP ${res.status} on ${path}.`,
        status: res.status,
        code: res.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "UPSTREAM_BAD_REQUEST",
        retryable: res.status >= 500,
        rateLimit,
      });
    }

    return { body, rateLimit, httpStatus: res.status, latencyMs };
  }

  async searchPosts(
    query: string,
    options: ProviderSearchOptions = {}
  ): Promise<ProviderSearchResult> {
    const isFullArchive = Boolean(options.fullArchive);
    const endpoint = isFullArchive ? "/tweets/search/all" : "/tweets/search/recent";
    const maxLen = isFullArchive ? 1024 : 512;
    const maxResultsCap = isFullArchive ? 500 : 100;
    const maxResults = Math.max(10, Math.min(options.maxResults ?? 25, maxResultsCap));
    const safeQuery = ensureEnglishQuery(query, maxLen);

    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXTweet[]>(
      endpoint,
      {
        query: safeQuery,
        max_results: maxResults,
        next_token: options.nextToken,
        since_id: options.sinceId,
        start_time: options.startTime,
        end_time: options.endTime,
        "tweet.fields": TWEET_FIELDS,
        "user.fields": USER_FIELDS,
        "media.fields": MEDIA_FIELDS,
        expansions: EXPANSIONS,
      },
      isFullArchive ? "search_full_archive" : "search_recent"
    );

    const fetchedAt = new Date().toISOString();
    const rawUsers = body.includes?.users ?? [];
    const rawMedia = body.includes?.media ?? [];
    const userMap = new Map(rawUsers.map((u) => [String(u.id), u]));
    const mediaMap = new Map(rawMedia.map((m) => [m.media_key, m]));

    const rawTweets = body.data ?? [];
    const posts: NormalizedPost[] = [];
    let filteredNonEnglishCount = 0;

    for (const rawTweet of rawTweets) {
      const normalized = normalizeXTweet(
        rawTweet,
        userMap,
        mediaMap,
        endpoint,
        fetchedAt
      );
      if (normalized) {
        posts.push(normalized);
      } else {
        filteredNonEnglishCount += 1;
      }
    }

    const profiles = rawUsers
      .filter((u) => !u.protected)
      .map((u) => normalizeXProfile(u, endpoint, fetchedAt));

    const usage: ProviderUsageEvent = {
      provider: "x_official",
      endpoint,
      operation: isFullArchive ? "search_full_archive" : "search_recent",
      requestCount: 1,
      recordsReturned: rawTweets.length,
      httpStatus,
      latencyMs,
      rateLimit,
      estimatedCostUsd: Number((rawTweets.length * X_ESTIMATED_POST_READ_USD).toFixed(6)),
    };

    return {
      posts,
      profiles,
      nextToken: body.meta?.next_token ?? null,
      newestId: body.meta?.newest_id ?? null,
      oldestId: body.meta?.oldest_id ?? null,
      resultCount: body.meta?.result_count ?? rawTweets.length,
      filteredNonEnglishCount,
      usage,
    };
  }

  async lookupProfileByUsername(username: string): Promise<ProviderProfileLookupResult> {
    const clean = username.trim().replace(/^@+/, "");
    const endpoint = `/users/by/username/${encodeURIComponent(clean)}`;

    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXUser>(
      endpoint,
      { "user.fields": USER_FIELDS },
      "lookup_profile_by_username"
    );

    const fetchedAt = new Date().toISOString();
    const unavailableReason =
      body.errors && body.errors.length > 0
        ? body.errors[0]?.detail ?? body.errors[0]?.title ?? "Profile unavailable"
        : null;

    const profile = body.data
      ? normalizeXProfile(body.data, endpoint, fetchedAt)
      : null;

    return {
      profile,
      unavailableReason: profile?.isProtected
        ? "Account is protected on X and excluded from public indexing."
        : unavailableReason,
      usage: {
        provider: "x_official",
        endpoint: "/users/by/username/:username",
        operation: "lookup_profile_by_username",
        requestCount: 1,
        recordsReturned: profile ? 1 : 0,
        httpStatus,
        latencyMs,
        rateLimit,
        estimatedCostUsd: profile ? X_ESTIMATED_USER_READ_USD : 0,
      },
    };
  }

  async lookupProfilesByIds(ids: string[]): Promise<{
    profiles: NormalizedProfile[];
    unavailableUserIds: Array<{ externalId: string; reason: string }>;
    usage: ProviderUsageEvent;
  }> {
    const bounded = ids.slice(0, 100);
    const endpoint = "/users";
    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXUser[]>(
      endpoint,
      {
        ids: bounded.join(","),
        "user.fields": USER_FIELDS,
      },
      "batch_lookup_profiles"
    );

    const fetchedAt = new Date().toISOString();
    const profiles = (body.data ?? []).map((u) =>
      normalizeXProfile(u, endpoint, fetchedAt)
    );
    const unavailableUserIds = (body.errors ?? [])
      .filter((e) => e.resource_id || e.value)
      .map((e) => ({
        externalId: String(e.resource_id ?? e.value),
        reason: e.detail ?? e.title ?? "User unavailable on X",
      }));

    return {
      profiles,
      unavailableUserIds,
      usage: {
        provider: "x_official",
        endpoint,
        operation: "batch_lookup_profiles",
        requestCount: 1,
        recordsReturned: profiles.length,
        httpStatus,
        latencyMs,
        rateLimit,
        estimatedCostUsd: Number((profiles.length * X_ESTIMATED_USER_READ_USD).toFixed(6)),
      },
    };
  }

  async getUserTimeline(
    externalUserId: string,
    options: { maxResults?: number; paginationToken?: string; sinceId?: string } = {}
  ): Promise<ProviderTimelineResult> {
    const endpoint = `/users/${encodeURIComponent(externalUserId)}/tweets`;
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 25, 100));

    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXTweet[]>(
      endpoint,
      {
        max_results: maxResults,
        pagination_token: options.paginationToken,
        since_id: options.sinceId,
        "tweet.fields": TWEET_FIELDS,
        "user.fields": USER_FIELDS,
        "media.fields": MEDIA_FIELDS,
        expansions: EXPANSIONS,
      },
      "user_timeline"
    );

    const fetchedAt = new Date().toISOString();
    const rawUsers = body.includes?.users ?? [];
    const rawMedia = body.includes?.media ?? [];
    const userMap = new Map(rawUsers.map((u) => [String(u.id), u]));
    const mediaMap = new Map(rawMedia.map((m) => [m.media_key, m]));
    const rawTweets = body.data ?? [];

    const posts: NormalizedPost[] = [];
    let filteredNonEnglishCount = 0;
    for (const rawTweet of rawTweets) {
      const normalized = normalizeXTweet(
        rawTweet,
        userMap,
        mediaMap,
        "/users/:id/tweets",
        fetchedAt
      );
      if (normalized) posts.push(normalized);
      else filteredNonEnglishCount += 1;
    }

    const authorRaw = userMap.get(externalUserId);
    const profile = authorRaw
      ? normalizeXProfile(authorRaw, "/users/:id/tweets", fetchedAt)
      : null;

    return {
      posts,
      profile,
      nextToken: body.meta?.next_token ?? null,
      filteredNonEnglishCount,
      usage: {
        provider: "x_official",
        endpoint: "/users/:id/tweets",
        operation: "user_timeline",
        requestCount: 1,
        recordsReturned: rawTweets.length,
        httpStatus,
        latencyMs,
        rateLimit,
        estimatedCostUsd: Number((rawTweets.length * X_ESTIMATED_POST_READ_USD).toFixed(6)),
      },
    };
  }

  async batchLookupPosts(externalPostIds: string[]): Promise<ProviderBatchPostsResult> {
    const bounded = externalPostIds.slice(0, 100);
    const endpoint = "/tweets";

    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXTweet[]>(
      endpoint,
      {
        ids: bounded.join(","),
        "tweet.fields": TWEET_FIELDS,
        "user.fields": USER_FIELDS,
        "media.fields": MEDIA_FIELDS,
        expansions: EXPANSIONS,
      },
      "batch_lookup_posts"
    );

    const fetchedAt = new Date().toISOString();
    const rawUsers = body.includes?.users ?? [];
    const rawMedia = body.includes?.media ?? [];
    const userMap = new Map(rawUsers.map((u) => [String(u.id), u]));
    const mediaMap = new Map(rawMedia.map((m) => [m.media_key, m]));

    const rawTweets = body.data ?? [];
    const posts: NormalizedPost[] = [];
    for (const rawTweet of rawTweets) {
      const normalized = normalizeXTweet(rawTweet, userMap, mediaMap, endpoint, fetchedAt);
      if (normalized) posts.push(normalized);
    }

    const profiles = rawUsers
      .filter((u) => !u.protected)
      .map((u) => normalizeXProfile(u, endpoint, fetchedAt));

    const unavailablePostIds = (body.errors ?? [])
      .filter((e) => e.resource_id || e.value)
      .map((e) => ({
        externalId: String(e.resource_id ?? e.value),
        reason: e.detail ?? e.title ?? "Deleted or protected on X",
      }));

    return {
      posts,
      profiles,
      unavailablePostIds,
      usage: {
        provider: "x_official",
        endpoint,
        operation: "batch_lookup_posts",
        requestCount: 1,
        recordsReturned: rawTweets.length,
        httpStatus,
        latencyMs,
        rateLimit,
        estimatedCostUsd: Number((rawTweets.length * X_ESTIMATED_POST_READ_USD).toFixed(6)),
      },
    };
  }

  async getUserMentions(
    externalUserId: string,
    options: { maxResults?: number; paginationToken?: string } = {}
  ): Promise<ProviderMentionsResult> {
    const endpoint = `/users/${encodeURIComponent(externalUserId)}/mentions`;
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 20, 100));

    const { body, rateLimit, httpStatus, latencyMs } = await this.requestJson<RawXTweet[]>(
      endpoint,
      {
        max_results: maxResults,
        pagination_token: options.paginationToken,
        "tweet.fields": "author_id,created_at,lang",
        "user.fields": USER_FIELDS,
        expansions: "author_id",
      },
      "user_mentions"
    );

    const fetchedAt = new Date().toISOString();
    const rawUsers = body.includes?.users ?? [];
    const profiles = rawUsers
      .filter((u) => !u.protected)
      .map((u) => normalizeXProfile(u, "/users/:id/mentions", fetchedAt));

    const mentionedAuthorIds = Array.from(
      new Set(
        (body.data ?? [])
          .filter((t) => (t.lang ?? "").toLowerCase() === "en" && t.author_id)
          .map((t) => String(t.author_id))
      )
    );

    return {
      mentionedAuthorIds,
      profiles,
      nextToken: body.meta?.next_token ?? null,
      usage: {
        provider: "x_official",
        endpoint: "/users/:id/mentions",
        operation: "user_mentions",
        requestCount: 1,
        recordsReturned: (body.data ?? []).length,
        httpStatus,
        latencyMs,
        rateLimit,
        estimatedCostUsd: Number(
          ((body.data ?? []).length * X_ESTIMATED_POST_READ_USD).toFixed(6)
        ),
      },
    };
  }

  async getActualUsage(): Promise<ProviderActualUsageReport> {
    try {
      const dailyTweetUsage: Array<{ date: string; count: number }> = [];
      let creditBalanceUsd: number | null = null;

      try {
        const usageRes = await this.requestJson<{
          daily_project_usage?: {
            usage?: Array<{ date?: string; usage?: string | number }>;
          };
        }>("/usage/tweets", { days: 7 }, "usage_tweets");

        const items = usageRes.body.data?.daily_project_usage?.usage ?? [];
        for (const item of items) {
          if (item.date) {
            dailyTweetUsage.push({
              date: item.date,
              count: Number(item.usage ?? 0),
            });
          }
        }
      } catch {
        // Endpoint may not be enabled on every app configuration
      }

      try {
        const creditsRes = await this.requestJson<{
          balance?: number;
          credits_remaining_usd?: number;
        }>("/usage/credits", {}, "usage_credits");
        const bal =
          creditsRes.body.data?.credits_remaining_usd ?? creditsRes.body.data?.balance;
        if (typeof bal === "number" && Number.isFinite(bal)) {
          creditBalanceUsd = bal;
        }
      } catch {
        // Credit balance endpoint optional depending on X account plan
      }

      return {
        available: dailyTweetUsage.length > 0 || creditBalanceUsd !== null,
        dailyTweetUsage,
        creditBalanceUsd,
      };
    } catch (err) {
      return {
        available: false,
        dailyTweetUsage: [],
        creditBalanceUsd: null,
        error: err instanceof Error ? err.message : "Failed to fetch X API usage",
      };
    }
  }

  /**
   * Connected-account user-context fetch (isolated from public discovery).
   * Requests non_public_metrics & organic_metrics when available; gracefully falls back to public_metrics
   * for posts >30 days old or where X restricts private metric fields.
   */
  async getConnectedUserOwnAnalytics(
    userAccessToken: string,
    externalUserId: string,
    maxResults = 20
  ): Promise<{
    posts: Array<{
      externalPostId: string;
      textExcerpt: string;
      publishedAt: string | null;
      impressions: number | null;
      likes: number | null;
      replies: number | null;
      reposts: number | null;
      quotes: number | null;
      bookmarks: number | null;
      urlLinkClicks: number | null;
      userProfileClicks: number | null;
      metricScope: "public" | "non_public" | "organic";
      authorizedFields: string[];
    }>;
    privateFieldsAvailable: boolean;
    note: string;
  }> {
    const endpoint = `/users/${encodeURIComponent(externalUserId)}/tweets`;
    let body: RawXResponse<RawXTweet[]>;
    let privateFieldsAvailable = true;
    let note = "Retrieved authorized own-account metrics via official X OAuth 2.0.";

    try {
      const res = await this.requestJson<RawXTweet[]>(
        endpoint,
        {
          max_results: Math.max(5, Math.min(maxResults, 50)),
          "tweet.fields":
            "created_at,public_metrics,non_public_metrics,organic_metrics",
        },
        "connected_own_analytics",
        userAccessToken
      );
      body = res.body;
    } catch (err) {
      if (err instanceof ProviderError && (err.status === 400 || err.status === 403)) {
        privateFieldsAvailable = false;
        note =
          "X did not authorize non_public_metrics/organic_metrics for this token or post age (>30 days); showing only authorized public_metrics.";
        const fallback = await this.requestJson<RawXTweet[]>(
          endpoint,
          {
            max_results: Math.max(5, Math.min(maxResults, 50)),
            "tweet.fields": "created_at,public_metrics",
          },
          "connected_own_analytics_public_fallback",
          userAccessToken
        );
        body = fallback.body;
      } else {
        throw err;
      }
    }

    const posts = (body.data ?? []).map((t) => {
      const authorizedFields: string[] = [];
      if (t.public_metrics) authorizedFields.push("public_metrics");
      if (t.non_public_metrics) authorizedFields.push("non_public_metrics");
      if (t.organic_metrics) authorizedFields.push("organic_metrics");

      const metricScope: "public" | "non_public" | "organic" = t.organic_metrics
        ? "organic"
        : t.non_public_metrics
          ? "non_public"
          : "public";

      return {
        externalPostId: String(t.id),
        textExcerpt: t.text.slice(0, 280),
        publishedAt: t.created_at ?? null,
        impressions:
          t.organic_metrics?.impression_count ??
          t.non_public_metrics?.impression_count ??
          t.public_metrics?.impression_count ??
          null,
        likes: t.organic_metrics?.like_count ?? t.public_metrics?.like_count ?? null,
        replies: t.organic_metrics?.reply_count ?? t.public_metrics?.reply_count ?? null,
        reposts:
          t.organic_metrics?.retweet_count ??
          t.public_metrics?.repost_count ??
          t.public_metrics?.retweet_count ??
          null,
        quotes: t.public_metrics?.quote_count ?? null,
        bookmarks: t.public_metrics?.bookmark_count ?? null,
        urlLinkClicks:
          t.organic_metrics?.url_link_clicks ??
          t.non_public_metrics?.url_link_clicks ??
          null,
        userProfileClicks:
          t.organic_metrics?.user_profile_clicks ??
          t.non_public_metrics?.user_profile_clicks ??
          null,
        metricScope,
        authorizedFields,
      };
    });

    return { posts, privateFieldsAvailable, note };
  }
}
