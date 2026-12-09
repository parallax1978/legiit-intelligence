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
  type ProviderTimelineOptions,
  type ProviderTimelineResult,
  type ProviderUsageEvent,
  type SocialDataProvider,
} from "@/lib/providers/types";
import { computeCostBreakdown } from "@/lib/intelligence/model-router";
import { PERFORMANCE_RULES, SMALL_CREATOR_FOLLOWER_LIMIT } from "@/lib/intelligence/performance-proof";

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
const X_SNOWFLAKE_EPOCH_MS = 1_288_834_974_657;
const MAX_X_STATUS_ID = (1n << 63n) - 1n;
const DAY_MS = 86_400_000;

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
  return typeof val === "number" && Number.isSafeInteger(val) && val >= 0 ? val : null;
}

function parseStatusId(value: unknown): string | null {
  if (typeof value !== "string" || !/^[1-9]\d{4,18}$/.test(value)) return null;
  return BigInt(value) <= MAX_X_STATUS_ID ? value : null;
}

interface XPostReference {
  externalId: string;
  author: string | null;
  canonicalUrl: string;
}

function parseXPostReference(value: unknown): XPostReference | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/web|([a-z0-9_]{1,15}))\/status\/([1-9]\d{4,18})(?:\/(?:photo|video)\/[1-9]\d*)?\/?(?:[?#][^\s]*)?$/i
  );
  const externalId = parseStatusId(match?.[2]);
  if (!match || !externalId) return null;
  const author = match[1] && match[1].toLowerCase() !== "i" ? match[1] : null;
  return {
    externalId,
    author,
    canonicalUrl: buildCanonicalXPostUrl(author ?? "i", externalId),
  };
}

function extractCitationValues(body: XaiResponsesBody): unknown[] {
  const citations: unknown[] = (body.citations ?? [])
    .map((citation) => typeof citation === "string" ? citation : citation?.url);
  for (const item of body.output ?? []) {
    for (const part of item.content ?? []) {
      for (const annotation of part.annotations ?? []) {
        if (annotation.type === "url_citation") citations.push(annotation.url);
      }
    }
  }
  return citations;
}

function extractPostCitations(body: XaiResponsesBody): Map<string, XPostReference[]> {
  const references = new Map<string, XPostReference[]>();
  function addCitation(value: unknown) {
    const reference = parseXPostReference(value);
    if (!reference) return;
    const existing = references.get(reference.externalId) ?? [];
    existing.push(reference);
    references.set(reference.externalId, existing);
  }

  for (const citation of extractCitationValues(body)) addCitation(citation);
  return references;
}

function timestampFromStatusId(id: string, now: number): number | null {
  // Current X status IDs are Snowflakes. Older sequential IDs lack a timestamp.
  if (id.length < 16) return null;
  const timestamp = Number(BigInt(id) >> 22n) + X_SNOWFLAKE_EPOCH_MS;
  return timestamp <= now ? timestamp : null;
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
 * - Requests require native `x_search` and explicit zero-fetch responses leave no evidence.
 * - Every accepted post matches an X status URL supplied in provider citation metadata.
 * - Post excerpts, metrics, and handles lacking a named citation are reported by Grok.
 * - Missing and invalid metrics stay `null`.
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
      signal: AbortSignal.timeout(params.timeoutMs ?? 22_000),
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
    latencyMs: number,
    selection: {
      maxResults: number;
      startAt?: number;
      endAt?: number;
      afterId?: bigint;
      username?: string;
      requestedIds?: ReadonlySet<string>;
    }
  ): {
    posts: NormalizedPost[];
    profiles: NormalizedProfile[];
    filteredNonEnglishCount: number;
    usage: ProviderUsageEvent;
  } {
    const now = Date.now();
    const fetchedAt = new Date(now).toISOString();
    const citedPosts = extractPostCitations(body);
    const rawText = extractOutputTextFromResponsesBody(body);
    const toolDetails = body.usage?.server_side_tool_usage_details;

    // Never trust model memory if tool telemetry explicitly confirms 0 X posts were fetched
    const confirmedZeroFetch =
      toolDetails !== undefined &&
      typeof toolDetails.x_posts_fetched === "number" &&
      toolDetails.x_posts_fetched === 0;

    let rawPostList: Record<string, unknown>[] = [];
    if (!confirmedZeroFetch) {
      try {
        const json = parseJsonFromModelText(rawText) as { posts?: unknown };
        if (Array.isArray(json?.posts)) {
          rawPostList = json.posts.filter(
            (item): item is Record<string, unknown> =>
              typeof item === "object" && item !== null
          );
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
      if (posts.length >= selection.maxResults) break;
      if (typeof item.language !== "string" || !/^(?:en(?:[-_][a-z]{2})?|eng|english)$/i.test(item.language.trim())) {
        filteredNonEnglishCount += 1;
        continue;
      }

      const externalId = parseStatusId(item.external_id);
      if (!externalId || seenPostIds.has(externalId)) continue;
      if (selection.requestedIds && !selection.requestedIds.has(externalId)) continue;
      if (selection.afterId !== undefined && BigInt(externalId) <= selection.afterId) continue;

      const publishedAt = timestampFromStatusId(externalId, now);
      if (publishedAt === null || publishedAt < (selection.startAt ?? 0) ||
          publishedAt > (selection.endAt ?? now)) continue;
      const username = typeof item.author_username === "string"
        ? item.author_username.trim().replace(/^@/, "")
        : "";
      if (!/^[a-z0-9_]{1,15}$/i.test(username) || username.toLowerCase() === "i") continue;
      if (selection.username && selection.username.toLowerCase() !== username.toLowerCase()) continue;

      const claimedUrl = parseXPostReference(item.url);
      if (claimedUrl?.externalId !== externalId ||
          (claimedUrl.author && claimedUrl.author.toLowerCase() !== username.toLowerCase())) continue;

      const citations = citedPosts.get(externalId);
      const namedCitations = citations?.filter((citation) => citation.author !== null) ?? [];
      const verifiedCitation = namedCitations.length > 0
        ? namedCitations.find((citation) => citation.author?.toLowerCase() === username.toLowerCase())
        : citations?.[0];
      if (!verifiedCitation) continue;

      const text = typeof item.text === "string" ? item.text.trim() : "";
      if (!text) continue;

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

      posts.push({
        platformSlug: "x",
        externalId,
        authorExternalId,
        authorUsername: username,
        text,
        contentFormat,
        postType,
        language: "en",
        publishedAt: new Date(publishedAt).toISOString(),
        conversationId: null,
        referencedPostExternalId: null,
        canonicalUrl: verifiedCitation.canonicalUrl,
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
          citationUrl: verifiedCitation.canonicalUrl,
        },
      });
    }

    const tokensIn = body.usage?.input_tokens ?? 0;
    const cachedTokens = body.usage?.input_tokens_details?.cached_tokens ?? 0;
    const tokensOut = body.usage?.output_tokens ?? 0;
    const reasoningTokens = body.usage?.output_tokens_details?.reasoning_tokens ?? 0;
    const xSearchCalls = toolDetails?.x_search_calls ?? 1;
    const xPostsFetched = toolDetails?.x_posts_fetched ?? rawPostList.length;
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
    const now = Date.now();
    const sinceId = parseStatusId(options.sinceId);
    const sinceTime = sinceId ? timestampFromStatusId(sinceId, now) : null;
    const requestedStart = options.startTime ? Date.parse(options.startTime) : NaN;
    const defaultStart = new Date(now - 7 * DAY_MS).setUTCHours(0, 0, 0, 0);
    const startAt = Math.max(
      Number.isFinite(requestedStart) ? requestedStart : defaultStart,
      sinceTime ?? -Infinity
    );
    const endAt = options.endTime ? Date.parse(options.endTime) : NaN;
    const performanceFocus = options.performanceGoal
      ? `\nUse the supplied topic terms as the native query and prefer x_semantic_search for natural-language topics. Keep numeric targets and research instructions outside the tool's search text. When using a tool option for engagement ranking, keep the topic terms broad. From the retrieved posts, rank concrete examples with the strongest observed response first, such as ${PERFORMANCE_RULES.views.absoluteFloor} observed views, ${PERFORMANCE_RULES.likes.absoluteFloor} observed likes, or ${PERFORMANCE_RULES.reposts.absoluteFloor} observed reposts. Include other relevant leads if the tool result has limited metrics. A separate check will qualify the evidence. Copy the observed creator follower count when available.${options.performanceGoal === "smaller_creators"
        ? ` Seek independent accounts with up to ${SMALL_CREATOR_FOLLOWER_LIMIT} followers and disproportionate response. Keep promising posts from accounts whose audience size is unavailable for a separate profile check.`
        : " Seek posts from a range of creator sizes."}`
      : "";

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_search_posts",
      maxTurns: options.maxTurns ?? 1,
      timeoutMs: options.timeoutMs,
      jsonSchema: { name: "x_posts_payload", schema: XAI_POSTS_JSON_SCHEMA },
      xSearchConfig: {
        from_date: new Date(startAt).toISOString().slice(0, 10),
        to_date: Number.isFinite(endAt) ? new Date(endAt).toISOString().slice(0, 10) : undefined,
      },
      instructions: `Execute ONE focused x_search call (x_semantic_search or x_keyword_search; do NOT call x_thread_fetch) to retrieve up to ${maxResults} real, recent, public ENGLISH X posts matching the topic.
STRICT DATA INTEGRITY RULES:
- ONLY return real posts actually returned by x_search right now with verbatim post text, exact numeric status IDs, and exact author handles.
- Keep each post "text" verbatim up to the first 380 characters (if a post is a long thread or X article, copy the first 380 characters verbatim rather than streaming thousands of words) and keep "author_bio" under 100 characters (or null).
- NEVER invent posts, IDs, handles, bios, or numbers.
- Copy exact observed impressions, likes, replies, reposts, quotes, bookmarks, and author_followers_count ONLY when explicitly shown in x_search results; otherwise return null.${performanceFocus}`,
      prompt: options.performanceGoal
        ? `Topic: ${cleanQuery}`
        : `Find up to ${maxResults} recent high-signal English X posts about: ${cleanQuery}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_search",
      "xai_search_posts",
      httpStatus,
      latencyMs,
      {
        maxResults,
        startAt,
        endAt: Number.isFinite(endAt) ? endAt : undefined,
        afterId: sinceId && sinceTime !== null ? BigInt(sinceId) : undefined,
      }
    );

    const orderedIds = normalized.posts
      .map((post) => BigInt(post.externalId))
      .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    return {
      posts: normalized.posts,
      profiles: normalized.profiles,
      nextToken: null,
      newestId: orderedIds[0]?.toString() ?? null,
      oldestId: orderedIds.at(-1)?.toString() ?? null,
      resultCount: normalized.posts.length,
      filteredNonEnglishCount: normalized.filteredNonEnglishCount,
      usage: normalized.usage,
    };
  }

  async lookupProfileByUsername(
    username: string,
    options?: { timeoutMs?: number; requireNativeEvidence?: boolean },
  ): Promise<ProviderProfileLookupResult> {
    const clean = sanitizeUsername(username);
    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_lookup_profile",
      maxTurns: 1,
      timeoutMs: options?.timeoutMs,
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

    const citedProfile = options?.requireNativeEvidence && extractCitationValues(body).some((value) => {
      const profile = typeof value === "string"
        ? /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/?(?:[?#]|$)/i.exec(value)
        : null;
      return profile?.[1]?.toLowerCase() === clean.toLowerCase();
    });
    const nativeEvidence = ((toolDetails?.x_users_fetched ?? 0) > 0 || citedProfile) && parsed.found === true &&
      typeof parsed.username === "string" && /^@?[a-z0-9_]{1,15}$/i.test(parsed.username.trim()) &&
      parsed.protected === false;
    const profile: NormalizedProfile | null =
      found && handleMatches && (!options?.requireNativeEvidence || nativeEvidence)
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
    options: ProviderTimelineOptions = {}
  ): Promise<ProviderTimelineResult> {
    const cleanHandle = sanitizeUsername(
      externalUserId.startsWith("handle:")
        ? externalUserId.slice("handle:".length)
        : externalUserId
    );
    const maxResults = Math.max(5, Math.min(options.maxResults ?? 10, 12));
    const defaultStart = new Date(Date.now() - 30 * DAY_MS).setUTCHours(0, 0, 0, 0);
    const requestedStart = options.startTime ? Date.parse(options.startTime) : NaN;
    const requestedEnd = options.endTime ? Date.parse(options.endTime) : NaN;
    const startAt = Number.isFinite(requestedStart) ? requestedStart : defaultStart;
    const endAt = Number.isFinite(requestedEnd) ? requestedEnd : undefined;
    const anchorIds = [...new Set((options.anchorPostIds ?? [])
      .map(parseStatusId).filter((id): id is string => id !== null))].slice(0, 6);
    const toolEndAt = endAt === undefined ? undefined : endAt + (anchorIds.length ? DAY_MS : 0);
    const historyRequest = anchorIds.length
      ? `Find these candidate status IDs in @${cleanHandle}'s handle-scoped results: ${anchorIds.join(", ")}. Include every candidate the tool returned as part of this handle's timeline. Then include recent prior posts of the same format and type for comparison. Choose prior posts by proximity in time, independent of result metrics.`
      : `Retrieve up to ${maxResults} recent public English posts by @${cleanHandle}`;

    const { body, httpStatus, latencyMs } = await this.callResponsesWithXSearch({
      operation: "xai_user_timeline",
      maxTurns: 1,
      timeoutMs: options.timeoutMs,
      jsonSchema: { name: "x_timeline_payload", schema: XAI_POSTS_JSON_SCHEMA },
      xSearchConfig: {
        allowed_x_handles: [cleanHandle],
        from_date: new Date(startAt).toISOString().slice(0, 10),
        to_date: toolEndAt !== undefined && (!anchorIds.length || toolEndAt <= Date.now())
          ? new Date(toolEndAt).toISOString().slice(0, 10) : undefined,
      },
      instructions: `Use x_search to fetch up to ${maxResults} recent public ENGLISH posts authored by @${cleanHandle}.
STRICT DATA INTEGRITY RULES:
- Use a handle-scoped keyword or semantic call. Do not use x_thread_fetch for this timeline lookup.
- ONLY include real posts returned by x_search right now with verbatim text, real numeric status IDs, and exact observed metrics.
- Return null for any unobserved metric (never guess or fabricate numbers).`,
      prompt: historyRequest,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_search",
      "xai_user_timeline",
      httpStatus,
      latencyMs,
      { maxResults, startAt, endAt, username: cleanHandle }
    );

    return {
      posts: normalized.posts,
      profile: normalized.profiles[0] ?? null,
      nextToken: null,
      filteredNonEnglishCount: normalized.filteredNonEnglishCount,
      usage: normalized.usage,
    };
  }

  async batchLookupPosts(
    externalPostIds: string[],
    options?: { timeoutMs?: number }
  ): Promise<ProviderBatchPostsResult> {
    const bounded = Array.from(new Set(
      externalPostIds.map(parseStatusId).filter((id): id is string => id !== null)
    )).slice(0, 6);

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
      timeoutMs: options?.timeoutMs,
      jsonSchema: { name: "x_refresh_posts_payload", schema: XAI_POSTS_JSON_SCHEMA },
      instructions: `Use x_thread_fetch via x_search to fetch each exact status at the listed permalink.
STRICT DATA INTEGRITY RULES:
- Return only the listed original statuses that x_thread_fetch actually returned. Omit surrounding replies, parent posts, quote targets, and other thread material unless separately listed.
- Preserve each status ID, full author handle, and the first 380 characters of its verbatim post text. Cite each returned original status.
- Return null for any unobserved metric. Omit posts that were not returned by the tool.`,
      prompt: `Fetch these exact public X statuses and their observed counts:\n${bounded.map((id) => `https://x.com/i/status/${id}`).join("\n")}`,
    });

    const normalized = this.normalizeFromGrokOutput(
      body,
      "/v1/responses#x_thread_fetch",
      "xai_batch_lookup_posts",
      httpStatus,
      latencyMs,
      { maxResults: bounded.length, requestedIds: new Set(bounded) }
    );

    return {
      posts: normalized.posts,
      profiles: normalized.profiles,
      // Grok returns citations for found posts. A missing result cannot confirm removal.
      unavailablePostIds: [],
      nativePostsFetched: body.usage?.server_side_tool_usage_details?.x_posts_fetched,
      usage: normalized.usage,
    };
  }
}
