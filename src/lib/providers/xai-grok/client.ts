import { z } from "zod";
import type { ContentFormat, PostType } from "@/lib/supabase/types";
import { buildCanonicalXPostUrl, buildCanonicalXProfileUrl, sanitizeUsername } from "@/lib/utils";
import {
  ProviderError,
  ProviderNotConfiguredError,
  type NormalizedPost,
  type NormalizedProfile,
  type ProviderBatchPostsResult,
  type ProviderProfileLookupResult,
  type ProviderSearchOptions,
  type ProviderSearchResult,
  type ProviderTimelineResult,
  type ProviderUsageEvent,
  type SocialDataProvider,
} from "@/lib/providers/types";

export const XAI_API_BASE_URL = "https://api.x.ai/v1";
export const DEFAULT_XAI_SEARCH_MODEL = "grok-4.20-0309-non-reasoning";

// Reference xAI pricing: ~$5/1,000 x_search posts + ~$0.20-$2/1M tokens
const XAI_ESTIMATED_POST_USD = 0.005;

const GrokPostSchema = z.object({
  external_id: z.string().regex(/^\d{5,25}$/),
  url: z.string().url(),
  author_username: z.string().min(1).max(30),
  author_display_name: z.string().nullable().optional().default(null),
  author_bio: z.string().nullable().optional().default(null),
  author_followers_count: z.number().int().nonnegative().nullable().optional().default(null),
  text: z.string().min(1),
  published_at: z.string().nullable().optional().default(null),
  language: z.string().optional().default("en"),
  content_format: z
    .enum(["text", "image", "video", "link", "thread", "poll", "quote", "other"])
    .optional()
    .default("text"),
  post_type: z
    .enum(["original", "reply", "quote", "repost"])
    .optional()
    .default("original"),
  impressions: z.number().int().nonnegative().nullable().optional().default(null),
  likes: z.number().int().nonnegative().nullable().optional().default(null),
  replies: z.number().int().nonnegative().nullable().optional().default(null),
  reposts: z.number().int().nonnegative().nullable().optional().default(null),
  quotes: z.number().int().nonnegative().nullable().optional().default(null),
  bookmarks: z.number().int().nonnegative().nullable().optional().default(null),
});

const GrokSearchPayloadSchema = z.object({
  posts: z.array(GrokPostSchema).default([]),
});

const GrokProfilePayloadSchema = z.object({
  found: z.boolean().default(false),
  protected: z.boolean().optional().default(false),
  username: z.string().optional(),
  display_name: z.string().nullable().optional().default(null),
  bio: z.string().nullable().optional().default(null),
  followers_count: z.number().int().nonnegative().nullable().optional().default(null),
  following_count: z.number().int().nonnegative().nullable().optional().default(null),
  post_count: z.number().int().nonnegative().nullable().optional().default(null),
});

interface XaiResponsesBody {
  id?: string;
  output_text?: string;
  output?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<{ type?: string; url?: string }>;
    }>;
  }>;
  citations?: Array<string | { url?: string }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    server_side_tool_usage_details?: {
      x_posts_fetched?: number;
      x_users_fetched?: number;
    };
  };
  error?: string | { message?: string; code?: string };
  code?: string;
}

export function extractXStatusUrlsFromResponsesBody(body: XaiResponsesBody): Set<string> {
  const statusIds = new Set<string>();
  const pattern = /https?:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/(\d{5,25})/gi;

  const scan = (text: string | undefined) => {
    if (!text) return;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match[1]) statusIds.add(match[1]);
    }
  };

  for (const c of body.citations ?? []) {
    scan(typeof c === "string" ? c : c?.url);
  }
  for (const item of body.output ?? []) {
    for (const part of item.content ?? []) {
      for (const ann of part.annotations ?? []) {
        scan(ann.url);
      }
    }
  }
  return statusIds;
}

export function extractOutputTextFromResponsesBody(body: XaiResponsesBody): string {
  if (typeof body.output_text === "string" && body.output_text.trim().length > 0) {
    return body.output_text;
  }
  const chunks: string[] = [];
  for (const item of body.output ?? []) {
    for (const part of item.content ?? []) {
      if (typeof part.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

function parseJsonFromModelText(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;
  return JSON.parse(slice);
}

/**
 * First-party xAI Grok provider adapter backed by `POST https://api.x.ai/v1/responses`
 * with built-in server-side `x_search` tool.
 *
 * Integrity rules enforced strictly:
 * - Every returned post must have a valid X status ID and canonical `https://x.com/...` URL.
 * - When citation URLs are returned by `x_search`, post IDs are verified against them to prevent hallucination.
 * - Missing/unobserved metrics stay `null` (never coerced to 0 or guessed).
 * - Non-English posts are discarded on ingestion.
 */
export class XaiGrokProvider implements SocialDataProvider {
  public readonly providerKey = "xai_grok";
  public readonly platformSlug = "x" as const;

  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;

  constructor(params: {
    apiKey: string;
    model?: string;
    fetchFn?: typeof fetch;
    baseUrl?: string;
  }) {
    if (!params.apiKey || params.apiKey.trim().length < 15) {
      throw new ProviderNotConfiguredError(
        "xAI Grok API key (XAI_API_KEY) is missing or invalid."
      );
    }
    this.apiKey = params.apiKey.trim();
    this.model = params.model?.trim() || DEFAULT_XAI_SEARCH_MODEL;
    this.fetchFn = params.fetchFn ?? fetch;
    this.baseUrl = (params.baseUrl ?? XAI_API_BASE_URL).replace(/\/$/, "");
  }

  private async callResponsesWithXSearch(params: {
    instructions: string;
    prompt: string;
    xSearchConfig?: {
      from_date?: string;
      to_date?: string;
      allowed_x_handles?: string[];
    };
    operation: string;
  }): Promise<{
    body: XaiResponsesBody;
    httpStatus: number;
    latencyMs: number;
  }> {
    const started = Date.now();
    const xSearchTool: Record<string, unknown> = { type: "x_search" };
    if (params.xSearchConfig?.from_date) {
      xSearchTool.from_date = params.xSearchConfig.from_date.slice(0, 10);
    }
    if (params.xSearchConfig?.to_date) {
      xSearchTool.to_date = params.xSearchConfig.to_date.slice(0, 10);
    }
    if (
      params.xSearchConfig?.allowed_x_handles &&
      params.xSearchConfig.allowed_x_handles.length > 0
    ) {
      xSearchTool.allowed_x_handles = params.xSearchConfig.allowed_x_handles.slice(0, 10);
    }

    const res = await this.fetchFn(`${this.baseUrl}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        instructions: params.instructions,
        input: params.prompt,
        tools: [xSearchTool],
        max_turns: 3,
      }),
      cache: "no-store",
    });

    const latencyMs = Date.now() - started;
    let body: XaiResponsesBody = {};
    try {
      body = (await res.json()) as XaiResponsesBody;
    } catch {
      body = {};
    }

    const errMsg =
      typeof body.error === "string"
        ? body.error
        : body.error?.message ?? `xAI Grok API returned HTTP ${res.status} on ${params.operation}.`;

    if (res.status === 429) {
      const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "60", 10);
      throw new ProviderError({
        message: errMsg,
        status: 429,
        code: "RATE_LIMITED",
        retryable: true,
        rateLimit: {
          limit: null,
          remaining: 0,
          resetAtIso: null,
          retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60,
        },
      });
    }

    if (
      res.status === 402 ||
      (res.status === 403 &&
        /credits|spending limit|balance/i.test(errMsg))
    ) {
      throw new ProviderError({
        message: errMsg,
        status: res.status,
        code: "CREDITS_EXHAUSTED",
        retryable: false,
      });
    }

    if (res.status === 401 || res.status === 403) {
      throw new ProviderError({
        message: errMsg,
        status: res.status,
        code: res.status === 401 ? "UNAUTHORIZED" : "ENTITLEMENT_DENIED",
        retryable: false,
      });
    }

    if (!res.ok) {
      throw new ProviderError({
        message: errMsg,
        status: res.status,
        code: res.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "UPSTREAM_BAD_REQUEST",
        retryable: res.status >= 500,
      });
    }

    return { body, httpStatus: res.status, latencyMs };
  }

  private normalizeFromGrokOutput(
    body: XaiResponsesBody,
    endpoint: string,
    operation: string,
    httpStatus: number,
    latencyMs: number
  ): {
    posts: NormalizedPost[];
    profiles: NormalizedProfile[];
    filteredNonEnglishCount: number;
    usage: ProviderUsageEvent;
  } {
    const fetchedAt = new Date().toISOString();
    const citedStatusIds = extractXStatusUrlsFromResponsesBody(body);
    const rawText = extractOutputTextFromResponsesBody(body);

    let parsedPosts: z.infer<typeof GrokPostSchema>[] = [];
    try {
      const json = parseJsonFromModelText(rawText);
      const parsed = GrokSearchPayloadSchema.safeParse(json);
      if (parsed.success) {
        parsedPosts = parsed.data.posts;
      }
    } catch {
      parsedPosts = [];
    }

    const posts: NormalizedPost[] = [];
    const profileMap = new Map<string, NormalizedProfile>();
    let filteredNonEnglishCount = 0;

    for (const item of parsedPosts) {
      if ((item.language ?? "").toLowerCase() !== "en") {
        filteredNonEnglishCount += 1;
        continue;
      }
      // If x_search returned explicit status URL citations, enforce grounding against them
      if (citedStatusIds.size > 0 && !citedStatusIds.has(item.external_id)) {
        continue;
      }

      const username = sanitizeUsername(item.author_username);
      if (!username) continue;
      const authorExternalId = `handle:${username.toLowerCase()}`;

      if (!profileMap.has(authorExternalId)) {
        profileMap.set(authorExternalId, {
          platformSlug: "x",
          externalId: authorExternalId,
          username,
          displayName: item.author_display_name ?? null,
          bio: item.author_bio ?? null,
          verifiedType: null,
          profileImageUrl: null,
          canonicalUrl: buildCanonicalXProfileUrl(username),
          isProtected: false,
          followersCount: item.author_followers_count ?? null,
          followingCount: null,
          postCount: null,
          listedCount: null,
          accountCreatedAt: null,
          observedAt: fetchedAt,
          provenance: {
            provider: "xai_grok",
            endpoint,
            fetchedAt,
          },
        });
      }

      const rawMetricKeys: string[] = [];
      if (item.impressions !== null) rawMetricKeys.push("impression_count");
      if (item.likes !== null) rawMetricKeys.push("like_count");
      if (item.replies !== null) rawMetricKeys.push("reply_count");
      if (item.reposts !== null) rawMetricKeys.push("repost_count");
      if (item.quotes !== null) rawMetricKeys.push("quote_count");
      if (item.bookmarks !== null) rawMetricKeys.push("bookmark_count");

      const publishedIso =
        item.published_at && !Number.isNaN(new Date(item.published_at).getTime())
          ? new Date(item.published_at).toISOString()
          : fetchedAt;

      posts.push({
        platformSlug: "x",
        externalId: item.external_id,
        authorExternalId,
        authorUsername: username,
        text: item.text,
        contentFormat: item.content_format as ContentFormat,
        postType: item.post_type as PostType,
        language: "en",
        publishedAt: publishedIso,
        conversationId: null,
        referencedPostExternalId: null,
        canonicalUrl: buildCanonicalXPostUrl(username, item.external_id),
        hasMedia: item.content_format === "image" || item.content_format === "video",
        mediaTypes:
          item.content_format === "image"
            ? ["photo"]
            : item.content_format === "video"
              ? ["video"]
              : [],
        entities: {
          hashtags: Array.from(item.text.matchAll(/#([A-Za-z0-9_]+)/g)).map((m) => m[1]!),
          mentions: Array.from(item.text.matchAll(/@([A-Za-z0-9_]+)/g)).map((m) => m[1]!),
          urls: [],
        },
        metrics: {
          observedAt: fetchedAt,
          impressions: item.impressions,
          likes: item.likes,
          replies: item.replies,
          reposts: item.reposts,
          quotes: item.quotes,
          bookmarks: item.bookmarks,
          rawMetricKeys,
        },
        provenance: {
          provider: "xai_grok",
          endpoint,
          fetchedAt,
        },
      });
    }

    const fetchedPostsCount =
      body.usage?.server_side_tool_usage_details?.x_posts_fetched ?? posts.length;
    const ticks = (body.usage as { cost_in_usd_ticks?: number } | undefined)?.cost_in_usd_ticks;
    const estimatedCostUsd =
      typeof ticks === "number" && Number.isFinite(ticks) && ticks > 0
        ? Number((ticks / 1e10).toFixed(6))
        : Number((fetchedPostsCount * XAI_ESTIMATED_POST_USD).toFixed(6));

    return {
      posts,
      profiles: Array.from(profileMap.values()),
      filteredNonEnglishCount,
      usage: {
        provider: "xai_grok",
        endpoint,
        operation,
        requestCount: 1,
        recordsReturned: posts.length,
        httpStatus,
        latencyMs,
        rateLimit: {
          limit: null,
          remaining: null,
          resetAtIso: null,
          retryAfterSeconds: null,
        },
        estimatedCostUsd,
      },
    };
  }

  async searchPosts(
    query: string,
    options: ProviderSearchOptions = {}
  ): Promise<ProviderSearchResult> {
    const cleanQuery = query.replace(/-is:retweet/gi, "").replace(/\blang:\w+/gi, "").trim();
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 15, 25));
    const fromDate =
      options.startTime?.slice(0, 10) ??
      new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_search_posts",
      xSearchConfig: {
        from_date: fromDate,
        to_date: options.endTime?.slice(0, 10),
      },
      instructions: `Use the x_search tool to find up to ${maxResults} real, recent, public ENGLISH X posts matching the user's query.
STRICT RULES:
- ONLY return real posts actually returned by x_search right now. NEVER invent posts, handles, IDs, or metrics.
- Extract the exact numeric status ID from each real x.com/<username>/status/<id> URL.
- For ANY metric not explicitly shown by x_search (impressions, likes, replies, reposts, quotes, bookmarks, author_followers_count), return null — NEVER guess or zero-fill.
- Return ONLY raw JSON matching: {"posts": [{"external_id": "digits", "url": "https://x.com/...", "author_username": "handle", "author_display_name": "name or null", "author_bio": "bio or null", "author_followers_count": number_or_null, "text": "exact post text", "published_at": "ISO-8601 UTC or null", "language": "en", "content_format": "text|image|video|link|thread|poll|quote|other", "post_type": "original|reply|quote|repost", "impressions": number_or_null, "likes": number_or_null, "replies": number_or_null, "reposts": number_or_null, "quotes": number_or_null, "bookmarks": number_or_null}]}`,
      prompt: `Search recent public English X posts for: ${cleanQuery}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_search",
      "xai_search_posts",
      httpStatus,
      latencyMs
    );

    return {
      posts: normalized.posts,
      profiles: normalized.profiles,
      nextToken: null,
      newestId: normalized.posts[0]?.externalId ?? null,
      oldestId: normalized.posts[normalized.posts.length - 1]?.externalId ?? null,
      resultCount: normalized.posts.length,
      filteredNonEnglishCount: normalized.filteredNonEnglishCount,
      usage: normalized.usage,
    };
  }

  async lookupProfileByUsername(username: string): Promise<ProviderProfileLookupResult> {
    const clean = sanitizeUsername(username);
    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_lookup_profile",
      xSearchConfig: { allowed_x_handles: [clean] },
      instructions: `Use x_search to inspect the public X profile @${clean}.
NEVER invent details. Return null for any unobserved field.
Return ONLY JSON: {"found": boolean, "protected": boolean, "username": "${clean}", "display_name": string|null, "bio": string|null, "followers_count": number|null, "following_count": number|null, "post_count": number|null}.`,
      prompt: `Look up public X profile metadata for @${clean}`,
    });

    const fetchedAt = new Date().toISOString();
    const rawText = extractOutputTextFromResponsesBody(body);
    let parsed = GrokProfilePayloadSchema.parse({ found: false });
    try {
      const result = GrokProfilePayloadSchema.safeParse(parseJsonFromModelText(rawText));
      if (result.success) parsed = result.data;
    } catch {
      // keep not-found fallback
    }

    const profile: NormalizedProfile | null = parsed.found
      ? {
          platformSlug: "x",
          externalId: `handle:${clean.toLowerCase()}`,
          username: sanitizeUsername(parsed.username || clean) || clean,
          displayName: parsed.display_name ?? null,
          bio: parsed.bio ?? null,
          verifiedType: null,
          profileImageUrl: null,
          canonicalUrl: buildCanonicalXProfileUrl(clean),
          isProtected: Boolean(parsed.protected),
          followersCount: parsed.followers_count ?? null,
          followingCount: parsed.following_count ?? null,
          postCount: parsed.post_count ?? null,
          listedCount: null,
          accountCreatedAt: null,
          observedAt: fetchedAt,
          provenance: {
            provider: "xai_grok",
            endpoint: "/v1/responses#x_search",
            fetchedAt,
          },
        }
      : null;

    return {
      profile,
      unavailableReason: !profile
        ? "Profile not found via Grok x_search."
        : profile.isProtected
          ? "Account is protected on X."
          : null,
      usage: {
        provider: "xai_grok",
        endpoint: "/v1/responses#x_search",
        operation: "xai_lookup_profile",
        requestCount: 1,
        recordsReturned: profile ? 1 : 0,
        httpStatus,
        latencyMs,
        rateLimit: {
          limit: null,
          remaining: null,
          resetAtIso: null,
          retryAfterSeconds: null,
        },
        estimatedCostUsd: 0.01,
      },
    };
  }

  async lookupProfilesByIds(ids: string[]): Promise<{
    profiles: NormalizedProfile[];
    unavailableUserIds: Array<{ externalId: string; reason: string }>;
    usage: ProviderUsageEvent;
  }> {
    const handles = ids
      .map((id) => (id.startsWith("handle:") ? id.slice("handle:".length) : id))
      .map(sanitizeUsername)
      .filter(Boolean)
      .slice(0, 5);

    const profiles: NormalizedProfile[] = [];
    const unavailableUserIds: Array<{ externalId: string; reason: string }> = [];
    let totalLatency = 0;

    for (const h of handles) {
      const res = await this.lookupProfileByUsername(h);
      totalLatency += res.usage.latencyMs;
      if (res.profile) profiles.push(res.profile);
      else unavailableUserIds.push({ externalId: `handle:${h.toLowerCase()}`, reason: res.unavailableReason ?? "Not found" });
    }

    return {
      profiles,
      unavailableUserIds,
      usage: {
        provider: "xai_grok",
        endpoint: "/v1/responses#x_search",
        operation: "xai_batch_lookup_profiles",
        requestCount: handles.length,
        recordsReturned: profiles.length,
        httpStatus: 200,
        latencyMs: totalLatency,
        rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
        estimatedCostUsd: Number((handles.length * 0.01).toFixed(6)),
      },
    };
  }

  async getUserTimeline(
    externalUserId: string,
    options: { maxResults?: number } = {}
  ): Promise<ProviderTimelineResult> {
    const cleanHandle = sanitizeUsername(
      externalUserId.startsWith("handle:")
        ? externalUserId.slice("handle:".length)
        : externalUserId
    );
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 15, 25));

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_user_timeline",
      xSearchConfig: {
        allowed_x_handles: [cleanHandle],
        from_date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
      },
      instructions: `Use x_search to fetch up to ${maxResults} recent public ENGLISH posts authored by @${cleanHandle}.
ONLY include real posts returned by x_search with real status IDs and URLs. Use null for any unobserved metrics.
Return ONLY JSON: {"posts": [{"external_id": "digits", "url": "https://x.com/...", "author_username": "${cleanHandle}", "author_display_name": string|null, "author_bio": string|null, "author_followers_count": number|null, "text": string, "published_at": string|null, "language": "en", "content_format": "text|image|video|link|thread|poll|quote|other", "post_type": "original|reply|quote|repost", "impressions": number|null, "likes": number|null, "replies": number|null, "reposts": number|null, "quotes": number|null, "bookmarks": number|null}]}`,
      prompt: `Retrieve recent English posts by @${cleanHandle}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_search",
      "xai_user_timeline",
      httpStatus,
      latencyMs
    );

    return {
      posts: normalized.posts,
      profile: normalized.profiles[0] ?? null,
      nextToken: null,
      filteredNonEnglishCount: normalized.filteredNonEnglishCount,
      usage: normalized.usage,
    };
  }

  async batchLookupPosts(externalPostIds: string[]): Promise<ProviderBatchPostsResult> {
    const bounded = externalPostIds.slice(0, 10);
    if (bounded.length === 0) {
      return {
        posts: [],
        profiles: [],
        unavailablePostIds: [],
        usage: {
          provider: "xai_grok",
          endpoint: "/v1/responses#x_search",
          operation: "xai_batch_lookup_posts",
          requestCount: 0,
          recordsReturned: 0,
          httpStatus: 200,
          latencyMs: 0,
          rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
          estimatedCostUsd: 0,
        },
      };
    }

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_batch_lookup_posts",
      instructions: `Use x_search to check these exact X post IDs and return current text and observed public metrics ONLY for posts still live. Return null for any unobserved metric.
Return ONLY JSON: {"posts": [{"external_id": "digits", "url": "https://x.com/...", "author_username": string, "author_display_name": string|null, "author_bio": string|null, "author_followers_count": number|null, "text": string, "published_at": string|null, "language": "en", "content_format": "text|image|video|link|thread|poll|quote|other", "post_type": "original|reply|quote|repost", "impressions": number|null, "likes": number|null, "replies": number|null, "reposts": number|null, "quotes": number|null, "bookmarks": number|null}]}`,
      prompt: `Look up current status and metrics for X post IDs: ${bounded.join(", ")}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_search",
      "xai_batch_lookup_posts",
      httpStatus,
      latencyMs
    );

    return {
      posts: normalized.posts,
      profiles: normalized.profiles,
      // Do not falsely tombstone on Grok search misses since x_search is not a compliance endpoint
      unavailablePostIds: [],
      usage: normalized.usage,
    };
  }
}
