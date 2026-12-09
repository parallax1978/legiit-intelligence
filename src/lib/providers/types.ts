import type { ContentFormat, PlatformSlug, PostType } from "@/lib/supabase/types";
import type { PerformanceQualification } from "@/lib/intelligence/types";

export interface ProviderRateLimitInfo {
  limit: number | null;
  remaining: number | null;
  resetAtIso: string | null;
  retryAfterSeconds: number | null;
}

export interface ProviderUsageEvent {
  provider: "xai_grok";
  modelName?: string;
  endpoint: string;
  operation: string;
  requestCount: number;
  recordsReturned: number;
  tokensIn?: number;
  tokensOut?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  xSearchCalls?: number;
  xPostsFetched?: number;
  xUsersFetched?: number;
  httpStatus: number;
  latencyMs: number;
  rateLimit: ProviderRateLimitInfo;
  actualCostUsd?: number | null;
  estimatedCostUsd: number;
  costSource?: "provider_reported" | "estimated" | "cached";
}

export interface NormalizedProfile {
  platformSlug: PlatformSlug;
  externalId: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  verifiedType: string | null;
  profileImageUrl: string | null;
  canonicalUrl: string;
  isProtected: boolean;
  followersCount: number | null;
  followingCount: number | null;
  postCount: number | null;
  listedCount: number | null;
  accountCreatedAt: string | null;
  observedAt: string;
  provenance: {
    provider: string;
    endpoint: string;
    fetchedAt: string;
  };
}

export interface NormalizedPostMetrics {
  observedAt: string;
  impressions: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
  quotes: number | null;
  bookmarks: number | null;
  rawMetricKeys: string[];
}

export interface NormalizedPost {
  platformSlug: PlatformSlug;
  externalId: string;
  authorExternalId: string;
  authorUsername: string;
  text: string;
  contentFormat: ContentFormat;
  postType: PostType;
  language: string;
  publishedAt: string;
  conversationId: string | null;
  referencedPostExternalId: string | null;
  canonicalUrl: string;
  hasMedia: boolean;
  mediaTypes: string[];
  entities: {
    hashtags: string[];
    mentions: string[];
    urls: string[];
  };
  metrics: NormalizedPostMetrics;
  provenance: {
    provider: string;
    endpoint: string;
    fetchedAt: string;
    citationUrl?: string;
    performanceQualification?: PerformanceQualification;
  };
}

export interface ProviderSearchOptions {
  maxResults?: number;
  nextToken?: string;
  sinceId?: string;
  startTime?: string;
  endTime?: string;
  fullArchive?: boolean;
  maxTurns?: number;
  timeoutMs?: number;
  performanceGoal?: "discover" | "smaller_creators";
}

export interface ProviderTimelineOptions {
  maxResults?: number;
  paginationToken?: string;
  sinceId?: string;
  startTime?: string;
  endTime?: string;
  timeoutMs?: number;
  anchorPostIds?: string[];
}

export interface ProviderSearchResult {
  posts: NormalizedPost[];
  profiles: NormalizedProfile[];
  nextToken: string | null;
  newestId: string | null;
  oldestId: string | null;
  resultCount: number;
  filteredNonEnglishCount: number;
  usage: ProviderUsageEvent;
}

export interface ProviderBatchPostsResult {
  posts: NormalizedPost[];
  profiles: NormalizedProfile[];
  unavailablePostIds: Array<{ externalId: string; reason: string }>;
  nativePostsFetched?: number;
  usage: ProviderUsageEvent;
}

export interface ProviderProfileLookupResult {
  profile: NormalizedProfile | null;
  unavailableReason: string | null;
  usage: ProviderUsageEvent;
}

export interface ProviderTimelineResult {
  posts: NormalizedPost[];
  profile: NormalizedProfile | null;
  nextToken: string | null;
  filteredNonEnglishCount: number;
  usage: ProviderUsageEvent;
}

export interface ProviderMentionsResult {
  mentionedAuthorIds: string[];
  profiles: NormalizedProfile[];
  nextToken: string | null;
  usage: ProviderUsageEvent;
}

export interface ProviderActualUsageReport {
  available: boolean;
  dailyTweetUsage: Array<{ date: string; count: number }>;
  creditBalanceUsd: number | null;
  error?: string;
}

export interface SocialDataProvider {
  readonly providerKey: string;
  readonly platformSlug: PlatformSlug;

  searchPosts(
    query: string,
    options?: ProviderSearchOptions
  ): Promise<ProviderSearchResult>;

  lookupProfileByUsername(
    username: string,
    options?: { timeoutMs?: number; requireNativeEvidence?: boolean },
  ): Promise<ProviderProfileLookupResult>;

  lookupProfilesByIds(ids: string[]): Promise<{
    profiles: NormalizedProfile[];
    unavailableUserIds: Array<{ externalId: string; reason: string }>;
    usage: ProviderUsageEvent;
  }>;

  getUserTimeline(
    externalUserId: string,
    options?: ProviderTimelineOptions
  ): Promise<ProviderTimelineResult>;

  batchLookupPosts(externalPostIds: string[], options?: { timeoutMs?: number }): Promise<ProviderBatchPostsResult>;

  getUserMentions?(
    externalUserId: string,
    options?: { maxResults?: number; paginationToken?: string }
  ): Promise<ProviderMentionsResult>;

  getActualUsage?(): Promise<ProviderActualUsageReport>;
}

export class ProviderError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly rateLimit?: ProviderRateLimitInfo;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    retryable: boolean;
    rateLimit?: ProviderRateLimitInfo;
  }) {
    super(params.message);
    this.name = "ProviderError";
    this.status = params.status;
    this.code = params.code;
    this.retryable = params.retryable;
    this.rateLimit = params.rateLimit;
  }
}

export class PlatformInDevelopmentError extends ProviderError {
  constructor(platform: PlatformSlug) {
    super({
      message: `${platform} integration is currently In Development. Only X (powered by xAI Grok x_search) is live at launch.`,
      status: 501,
      code: "PLATFORM_IN_DEVELOPMENT",
      retryable: false,
    });
    this.name = "PlatformInDevelopmentError";
  }
}

export class ProviderNotConfiguredError extends ProviderError {
  constructor(message: string) {
    super({
      message,
      status: 503,
      code: "PROVIDER_NOT_CONFIGURED",
      retryable: false,
    });
    this.name = "ProviderNotConfiguredError";
  }
}
