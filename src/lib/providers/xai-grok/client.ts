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
import { computeCostBreakdown } from "@/lib/intelligence/model-router";

export const XAI_API_BASE_URL = "https://api.x.ai/v1";
export const DEFAULT_XAI_SEARCH_MODEL = "grok-4.20-0309-non-reasoning";

const VALID_FORMATS = new Set<ContentFormat>([
  "text",
  "image",
  "video",
  "link",
  "thread",
  "poll",
  "quote",
  "other",
]);

const VALID_POST_TYPES = new Set<PostType>(["original", "reply", "quote", "repost"]);

const POST_ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "external_id",
    "url",
    "author_username",
    "author_display_name",
    "author_bio",
    "author_followers_count",
    "text",
    "published_at",
    "language",
    "content_format",
    "post_type",
    "impressions",
    "likes",
    "replies",
    "reposts",
    "quotes",
    "bookmarks",
  ],
  properties: {
    external_id: { type: "string" },
    url: { type: "string" },
    author_username: { type: "string" },
    author_display_name: { type: ["string", "null"] },
    author_bio: { type: ["string", "null"] },
    author_followers_count: { type: ["integer", "null"] },
    text: { type: "string" },
    published_at: { type: ["string", "null"] },
    language: { type: "string" },
    content_format: {
      type: "string",
      enum: ["text", "image", "video", "link", "thread", "poll", "quote", "other"],
    },
    post_type: {
      type: "string",
      enum: ["original", "reply", "quote", "repost"],
    },
    impressions: { type: ["integer", "null"] },
    likes: { type: ["integer", "null"] },
    replies: { type: ["integer", "null"] },
    reposts: { type: ["integer", "null"] },
    quotes: { type: ["integer", "null"] },
    bookmarks: { type: ["integer", "null"] },
  },
} as const;

const XAI_POSTS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["posts"],
  properties: {
    posts: {
      type: "array",
      items: POST_ITEM_SCHEMA,
    },
  },
} as const;

const XAI_REFRESH_POSTS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["posts", "unavailable_ids"],
  properties: {
    posts: {
      type: "array",
      items: POST_ITEM_SCHEMA,
    },
    unavailable_ids: {
      type: "array",
      items: { type: "string" },
    },
  },
} as const;

const XAI_PROFILE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "found",
    "protected",
    "username",
    "display_name",
    "bio",
    "followers_count",
    "following_count",
    "post_count",
    "verified_type",
  ],
  properties: {
    found: { type: "boolean" },
    protected: { type: "boolean" },
    username: { type: "string" },
    display_name: { type: ["string", "null"] },
    bio: { type: ["string", "null"] },
    followers_count: { type: ["integer", "null"] },
    following_count: { type: ["integer", "null"] },
    post_count: { type: ["integer", "null"] },
    verified_type: { type: ["string", "null"] },
  },
} as const;

interface XaiResponsesBody {
  id?: string;
  output_text?: string;
  output?: Array<{
    type?: string;
    name?: string;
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
    input_tokens_details?: {
      cached_tokens?: number;
    };
    output_tokens_details?: {
      reasoning_tokens?: number;
    };
    cost_in_usd_ticks?: number;
    server_side_tool_usage_details?: {
      x_search_calls?: number;
      x_posts_fetched?: number;
      x_users_fetched?: number;
    };
  };
  error?: string | { message?: string; code?: string };
  code?: string;
}

function toNullableNonNegInt(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = typeof val === "number" ? val : Number(String(val).replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function extractStatusId(externalId: unknown, url: unknown): string | null {
  if (externalId !== null && externalId !== undefined) {
    const s = String(externalId).trim();
    if (/^\d{5,25}$/.test(s)) return s;
  }
  if (typeof url === "string") {
    const m = url.match(/status\/(\d{5,25})/);
    if (m?.[1]) return m[1];
  }
  return null;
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
 * First-party xAI Grok provider adapter backed exclusively by `POST https://api.x.ai/v1/responses`
 * using the native server-side `x_search` tool (`x_keyword_search`, `x_semantic_search`,
 * `x_user_search`, and `x_thread_fetch`) with strict JSON Schema structured outputs.
 *
 * Verified integrity guarantees:
 * - `tool_choice: "required"` forces live `x_search` execution so Grok never answers from memory.
 * - Live fetch counts (`x_posts_fetched` / `x_users_fetched`) are verified when returned by xAI.
 * - Every returned post ID is cross-checked against `x_search` citation annotations when present.
 * - Unobserved metrics stay strictly `null` (never coerced to 0 or guessed).
 * - Non-English posts are excluded on ingestion.
 * - Exact USD cost is recorded from `usage.cost_in_usd_ticks / 1e10`.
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
    jsonSchema: { name: string; schema: Record<string, unknown> };
    xSearchConfig?: {
      from_date?: string;
      to_date?: string;
      allowed_x_handles?: string[];
    };
    operation: string;
    maxTurns?: number;
    timeoutMs?: number;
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
      xSearchTool.allowed_x_handles = params.xSearchConfig.allowed_x_handles.slice(0, 20);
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
        tool_choice: "required",
        instructions: params.instructions,
        input: params.prompt,
        tools: [xSearchTool],
        max_turns: params.maxTurns ?? 1,
        text: {
          format: {
            type: "json_schema",
            name: params.jsonSchema.name,
            strict: true,
            schema: params.jsonSchema.schema,
          },
        },
      }),
      cache: "no-store",
      ...(params.timeoutMs ? { signal: AbortSignal.timeout(params.timeoutMs) } : {}),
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
        : body.error?.message ??
          `xAI Grok API returned HTTP ${res.status} on ${params.operation}.`;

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
      (res.status === 403 && /credits|spending limit|balance/i.test(errMsg))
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
    unavailableIds: string[];
    filteredNonEnglishCount: number;
    usage: ProviderUsageEvent;
  } {
    const fetchedAt = new Date().toISOString();
    const citedStatusIds = extractXStatusUrlsFromResponsesBody(body);
    const rawText = extractOutputTextFromResponsesBody(body);
    const toolDetails = body.usage?.server_side_tool_usage_details;

    // Never trust model memory if tool telemetry explicitly confirms 0 X posts were fetched
    const confirmedZeroFetch =
      toolDetails !== undefined &&
      typeof toolDetails.x_posts_fetched === "number" &&
      toolDetails.x_posts_fetched === 0;

    let rawPostList: Record<string, unknown>[] = [];
    let unavailableIds: string[] = [];
    if (!confirmedZeroFetch) {
      try {
        const json = parseJsonFromModelText(rawText) as {
          posts?: unknown;
          unavailable_ids?: unknown;
        };
        if (Array.isArray(json?.posts)) {
          rawPostList = json.posts.filter(
            (item): item is Record<string, unknown> =>
              typeof item === "object" && item !== null
          );
        }
        if (Array.isArray(json?.unavailable_ids)) {
          unavailableIds = json.unavailable_ids
            .map((id) => String(id).trim())
            .filter((id) => /^\d{5,25}$/.test(id));
        }
      } catch {
        rawPostList = [];
      }
    }

    const posts: NormalizedPost[] = [];
    const seenPostIds = new Set<string>();
    const profileMap = new Map<string, NormalizedProfile>();
    let filteredNonEnglishCount = 0;

    for (const item of rawPostList) {
      const lang = String(item.language ?? "en").toLowerCase();
      if (!lang.startsWith("en")) {
        filteredNonEnglishCount += 1;
        continue;
      }

      const externalId = extractStatusId(item.external_id, item.url);
      if (!externalId || seenPostIds.has(externalId)) continue;

      // Strictly ground against citation annotations returned by x_search when present
      if (citedStatusIds.size > 0 && !citedStatusIds.has(externalId)) {
        continue;
      }

      const text = typeof item.text === "string" ? item.text.trim() : "";
      if (!text) continue;

      const rawUser =
        typeof item.author_username === "string"
          ? item.author_username
          : typeof item.url === "string"
            ? (item.url.match(/x\.com\/([A-Za-z0-9_]+)\/status/i)?.[1] ?? "")
            : "";
      const username = sanitizeUsername(rawUser);
      if (!username || username.toLowerCase() === "i") continue;

      seenPostIds.add(externalId);
      const authorExternalId = `handle:${username.toLowerCase()}`;
      const followersCount = toNullableNonNegInt(item.author_followers_count);

      if (!profileMap.has(authorExternalId)) {
        profileMap.set(authorExternalId, {
          platformSlug: "x",
          externalId: authorExternalId,
          username,
          displayName:
            typeof item.author_display_name === "string" && item.author_display_name.trim()
              ? item.author_display_name.trim()
              : null,
          bio:
            typeof item.author_bio === "string" && item.author_bio.trim()
              ? item.author_bio.trim()
              : null,
          verifiedType: null,
          profileImageUrl: null,
          canonicalUrl: buildCanonicalXProfileUrl(username),
          isProtected: false,
          followersCount,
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

      const rawFormat = String(item.content_format ?? "text").toLowerCase() as ContentFormat;
      const contentFormat: ContentFormat = VALID_FORMATS.has(rawFormat) ? rawFormat : "text";
      const rawType = String(item.post_type ?? "original").toLowerCase() as PostType;
      const postType: PostType = VALID_POST_TYPES.has(rawType) ? rawType : "original";

      const impressions = toNullableNonNegInt(item.impressions);
      const likes = toNullableNonNegInt(item.likes);
      const replies = toNullableNonNegInt(item.replies);
      const reposts = toNullableNonNegInt(item.reposts);
      const quotes = toNullableNonNegInt(item.quotes);
      const bookmarks = toNullableNonNegInt(item.bookmarks);

      const rawMetricKeys: string[] = [];
      if (impressions !== null) rawMetricKeys.push("impression_count");
      if (likes !== null) rawMetricKeys.push("like_count");
      if (replies !== null) rawMetricKeys.push("reply_count");
      if (reposts !== null) rawMetricKeys.push("repost_count");
      if (quotes !== null) rawMetricKeys.push("quote_count");
      if (bookmarks !== null) rawMetricKeys.push("bookmark_count");

      const publishedRaw = typeof item.published_at === "string" ? item.published_at : null;
      const publishedIso =
        publishedRaw && !Number.isNaN(new Date(publishedRaw).getTime())
          ? new Date(publishedRaw).toISOString()
          : fetchedAt;

      posts.push({
        platformSlug: "x",
        externalId,
        authorExternalId,
        authorUsername: username,
        text,
        contentFormat,
        postType,
        language: "en",
        publishedAt: publishedIso,
        conversationId: null,
        referencedPostExternalId: null,
        canonicalUrl: buildCanonicalXPostUrl(username, externalId),
        hasMedia: contentFormat === "image" || contentFormat === "video",
        mediaTypes:
          contentFormat === "image"
            ? ["photo"]
            : contentFormat === "video"
              ? ["video"]
              : [],
        entities: {
          hashtags: Array.from(text.matchAll(/#([A-Za-z0-9_]+)/g)).map((m) => m[1]!),
          mentions: Array.from(text.matchAll(/@([A-Za-z0-9_]+)/g)).map((m) => m[1]!),
          urls: [],
        },
        metrics: {
          observedAt: fetchedAt,
          impressions,
          likes,
          replies,
          reposts,
          quotes,
          bookmarks,
          rawMetricKeys,
        },
        provenance: {
          provider: "xai_grok",
          endpoint,
          fetchedAt,
        },
      });
    }

    const tokensIn = body.usage?.input_tokens ?? 0;
    const cachedTokens = body.usage?.input_tokens_details?.cached_tokens ?? 0;
    const tokensOut = body.usage?.output_tokens ?? 0;
    const reasoningTokens = body.usage?.output_tokens_details?.reasoning_tokens ?? 0;
    const xSearchCalls = toolDetails?.x_search_calls ?? 1;
    const xPostsFetched = toolDetails?.x_posts_fetched ?? posts.length;
    const xUsersFetched = toolDetails?.x_users_fetched ?? 0;

    const cost = computeCostBreakdown({
      model: this.model,
      inputTokens: tokensIn,
      cachedTokens,
      outputTokens: tokensOut,
      reasoningTokens,
      xPostsFetched,
      xUsersFetched,
      costInUsdTicks: body.usage?.cost_in_usd_ticks,
    });

    return {
      posts,
      profiles: Array.from(profileMap.values()),
      unavailableIds,
      filteredNonEnglishCount,
      usage: {
        provider: "xai_grok",
        modelName: this.model,
        endpoint,
        operation,
        requestCount: 1,
        recordsReturned: posts.length,
        tokensIn,
        tokensOut,
        cachedTokens,
        reasoningTokens,
        xSearchCalls,
        xPostsFetched,
        xUsersFetched,
        httpStatus,
        latencyMs,
        rateLimit: {
          limit: null,
          remaining: null,
          resetAtIso: null,
          retryAfterSeconds: null,
        },
        actualCostUsd: cost.actualCostUsd,
        estimatedCostUsd: cost.estimatedCostUsd,
        costSource: cost.costSource,
      },
    };
  }

  async searchPosts(
    query: string,
    options: ProviderSearchOptions = {}
  ): Promise<ProviderSearchResult> {
    const cleanQuery = query
      .replace(/-is:retweet/gi, "")
      .replace(/\blang:\w+/gi, "")
      .replace(/[()"]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 8, 12));
    const fromDate =
      options.startTime?.slice(0, 10) ??
      new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_search_posts",
      maxTurns: options.maxTurns ?? 1,
      timeoutMs: options.timeoutMs,
      jsonSchema: { name: "x_posts_payload", schema: XAI_POSTS_JSON_SCHEMA },
      xSearchConfig: {
        from_date: fromDate,
        to_date: options.endTime?.slice(0, 10),
      },
      instructions: `Execute ONE focused x_search call (x_semantic_search or x_keyword_search; do NOT call x_thread_fetch) to retrieve up to ${maxResults} real, recent, public ENGLISH X posts matching the topic.
STRICT DATA INTEGRITY RULES:
- ONLY return real posts actually returned by x_search right now with verbatim post text, exact numeric status IDs, and exact author handles.
- Keep each post "text" verbatim up to the first 380 characters (if a post is a long thread or X article, copy the first 380 characters verbatim rather than streaming thousands of words) and keep "author_bio" under 100 characters (or null).
- NEVER invent posts, IDs, handles, bios, or numbers.
- Copy exact observed impressions, likes, replies, reposts, quotes, bookmarks, and author_followers_count ONLY when explicitly shown in x_search results; otherwise return null.`,
      prompt: `Find up to ${maxResults} recent high-signal English X posts about: ${cleanQuery}`,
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
      maxTurns: 1,
      jsonSchema: { name: "x_profile_payload", schema: XAI_PROFILE_JSON_SCHEMA },
      instructions: `You MUST invoke x_user_search via the x_search tool to fetch live public X profile data for @${clean}.
STRICT DATA INTEGRITY RULES:
- NEVER answer from memory.
- Only set found=true if x_user_search returns a profile matching @${clean} (case-insensitive).
- Return null for any field (followers_count, following_count, post_count, bio, verified_type) NOT explicitly present in the x_user_search tool result.`,
      prompt: `Call x_user_search for exact X handle "${clean}" and return only fields observed in the tool result.`,
    });

    const fetchedAt = new Date().toISOString();
    const toolDetails = body.usage?.server_side_tool_usage_details;
    const confirmedZeroUsers =
      toolDetails !== undefined &&
      typeof toolDetails.x_users_fetched === "number" &&
      toolDetails.x_users_fetched === 0;

    const rawText = extractOutputTextFromResponsesBody(body);
    let parsed: Record<string, unknown> = { found: false };
    if (!confirmedZeroUsers) {
      try {
        const obj = parseJsonFromModelText(rawText);
        if (typeof obj === "object" && obj !== null) {
          parsed = obj as Record<string, unknown>;
        }
      } catch {
        parsed = { found: false };
      }
    }

    const found = Boolean(parsed.found);
    const resolvedUsername =
      sanitizeUsername(typeof parsed.username === "string" ? parsed.username : clean) || clean;
    const handleMatches = resolvedUsername.toLowerCase() === clean.toLowerCase();

    const profile: NormalizedProfile | null =
      found && handleMatches
        ? {
            platformSlug: "x",
            externalId: `handle:${clean.toLowerCase()}`,
            username: resolvedUsername,
            displayName:
              typeof parsed.display_name === "string" && parsed.display_name.trim()
                ? parsed.display_name.trim()
                : null,
            bio:
              typeof parsed.bio === "string" && parsed.bio.trim() ? parsed.bio.trim() : null,
            verifiedType:
              typeof parsed.verified_type === "string" && parsed.verified_type.trim()
                ? parsed.verified_type.trim()
                : null,
            profileImageUrl: null,
            canonicalUrl: buildCanonicalXProfileUrl(resolvedUsername),
            isProtected: Boolean(parsed.protected),
            followersCount: toNullableNonNegInt(parsed.followers_count),
            followingCount: toNullableNonNegInt(parsed.following_count),
            postCount: toNullableNonNegInt(parsed.post_count),
            listedCount: null,
            accountCreatedAt: null,
            observedAt: fetchedAt,
            provenance: {
              provider: "xai_grok",
              endpoint: "/v1/responses#x_user_search",
              fetchedAt,
            },
          }
        : null;

    const tokensIn = body.usage?.input_tokens ?? 0;
    const cachedTokens = body.usage?.input_tokens_details?.cached_tokens ?? 0;
    const tokensOut = body.usage?.output_tokens ?? 0;
    const reasoningTokens = body.usage?.output_tokens_details?.reasoning_tokens ?? 0;
    const xSearchCalls = toolDetails?.x_search_calls ?? 1;
    const xUsersFetched = toolDetails?.x_users_fetched ?? (profile ? 1 : 0);
    const xPostsFetched = toolDetails?.x_posts_fetched ?? 0;
    const cost = computeCostBreakdown({
      model: this.model,
      inputTokens: tokensIn,
      cachedTokens,
      outputTokens: tokensOut,
      reasoningTokens,
      xPostsFetched,
      xUsersFetched,
      costInUsdTicks: body.usage?.cost_in_usd_ticks,
    });

    return {
      profile,
      unavailableReason: !profile
        ? "Public X profile not found via Grok x_user_search."
        : profile.isProtected
          ? "Account is protected on X."
          : null,
      usage: {
        provider: "xai_grok",
        modelName: this.model,
        endpoint: "/v1/responses#x_user_search",
        operation: "xai_lookup_profile",
        requestCount: 1,
        recordsReturned: profile ? 1 : 0,
        tokensIn,
        tokensOut,
        cachedTokens,
        reasoningTokens,
        xSearchCalls,
        xPostsFetched,
        xUsersFetched,
        httpStatus,
        latencyMs,
        rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
        actualCostUsd: cost.actualCostUsd,
        estimatedCostUsd: cost.estimatedCostUsd,
        costSource: cost.costSource,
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
    let totalCost = 0;
    let totalActualCost = 0;
    let allProviderReported = handles.length > 0;
    let totalTokensIn = 0;
    let totalTokensOut = 0;
    let totalCachedTokens = 0;
    let totalReasoningTokens = 0;
    let totalSearchCalls = 0;
    let totalUsersFetched = 0;

    for (const h of handles) {
      const res = await this.lookupProfileByUsername(h);
      totalLatency += res.usage.latencyMs;
      totalCost += res.usage.estimatedCostUsd;
      totalTokensIn += res.usage.tokensIn ?? 0;
      totalTokensOut += res.usage.tokensOut ?? 0;
      totalCachedTokens += res.usage.cachedTokens ?? 0;
      totalReasoningTokens += res.usage.reasoningTokens ?? 0;
      totalSearchCalls += res.usage.xSearchCalls ?? 0;
      totalUsersFetched += res.usage.xUsersFetched ?? 0;
      if (res.usage.actualCostUsd != null) {
        totalActualCost += res.usage.actualCostUsd;
      } else {
        allProviderReported = false;
      }
      if (res.profile) profiles.push(res.profile);
      else
        unavailableUserIds.push({
          externalId: `handle:${h.toLowerCase()}`,
          reason: res.unavailableReason ?? "Not found",
        });
    }

    return {
      profiles,
      unavailableUserIds,
      usage: {
        provider: "xai_grok",
        modelName: this.model,
        endpoint: "/v1/responses#x_user_search",
        operation: "xai_batch_lookup_profiles",
        requestCount: handles.length,
        recordsReturned: profiles.length,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        cachedTokens: totalCachedTokens,
        reasoningTokens: totalReasoningTokens,
        xSearchCalls: totalSearchCalls,
        xPostsFetched: 0,
        xUsersFetched: totalUsersFetched,
        httpStatus: 200,
        latencyMs: totalLatency,
        rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
        actualCostUsd: allProviderReported ? Number(totalActualCost.toFixed(6)) : null,
        estimatedCostUsd: Number(totalCost.toFixed(6)),
        costSource: allProviderReported ? "provider_reported" : "estimated",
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
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 10, 12));

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_user_timeline",
      maxTurns: 1,
      jsonSchema: { name: "x_timeline_payload", schema: XAI_POSTS_JSON_SCHEMA },
      xSearchConfig: {
        allowed_x_handles: [cleanHandle],
        from_date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
      },
      instructions: `Use x_search to fetch up to ${maxResults} recent public ENGLISH posts authored by @${cleanHandle}.
STRICT DATA INTEGRITY RULES:
- ONLY include real posts returned by x_search right now with verbatim text, real numeric status IDs, and exact observed metrics.
- Return null for any unobserved metric (never guess or fabricate numbers).`,
      prompt: `Retrieve up to ${maxResults} recent public English posts by @${cleanHandle}`,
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
    const bounded = externalPostIds
      .map((id) => String(id).trim())
      .filter((id) => /^\d{5,25}$/.test(id))
      .slice(0, 6);

    if (bounded.length === 0) {
      return {
        posts: [],
        profiles: [],
        unavailablePostIds: [],
        usage: {
          provider: "xai_grok",
          modelName: this.model,
          endpoint: "/v1/responses#x_thread_fetch",
          operation: "xai_batch_lookup_posts",
          requestCount: 0,
          recordsReturned: 0,
          tokensIn: 0,
          tokensOut: 0,
          cachedTokens: 0,
          reasoningTokens: 0,
          xSearchCalls: 0,
          xPostsFetched: 0,
          xUsersFetched: 0,
          httpStatus: 200,
          latencyMs: 0,
          rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
          actualCostUsd: 0,
          estimatedCostUsd: 0,
          costSource: "cached",
        },
      };
    }

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_batch_lookup_posts",
      maxTurns: 1,
      jsonSchema: { name: "x_refresh_posts_payload", schema: XAI_REFRESH_POSTS_JSON_SCHEMA },
      instructions: `You MUST call x_thread_fetch via x_search for each requested post ID to fetch its current live text and observed public metrics.
STRICT DATA INTEGRITY RULES:
- ONLY return live posts verified by x_thread_fetch right now.
- Return null for any unobserved metric.
- If a requested post ID is confirmed deleted, suspended, or protected by x_thread_fetch, include that ID in unavailable_ids.`,
      prompt: `Call x_thread_fetch to check current live status and metrics for X post IDs: ${bounded.join(", ")}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_thread_fetch",
      "xai_batch_lookup_posts",
      httpStatus,
      latencyMs
    );

    const boundedSet = new Set(bounded);
    const unavailablePostIds = normalized.unavailableIds
      .filter((id) => boundedSet.has(id))
      .map((externalId) => ({
        externalId,
        reason: "Post unavailable or deleted per Grok x_thread_fetch check.",
      }));

    return {
      posts: normalized.posts,
      profiles: normalized.profiles,
      unavailablePostIds,
      usage: normalized.usage,
    };
  }
}
