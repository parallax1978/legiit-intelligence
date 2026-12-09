import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertCollectionAllowed } from "@/lib/ingestion/pipeline";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { ProviderError, type NormalizedPost, type ProviderUsageEvent } from "@/lib/providers/types";
import { createServiceRoleClient } from "@/lib/supabase/server";
import {
  getPerformanceCount,
  hasConsistentPerformanceCounts,
  hasEligiblePerformanceReach,
  isObservedCount,
  isQualifiedPerformanceSource,
  MINIMUM_BASELINE_MULTIPLE,
  MINIMUM_COMPARABLE_POSTS,
  parsePerformancePostLink,
  PERFORMANCE_METRICS,
  PERFORMANCE_QUALIFICATION_VERSION,
  PERFORMANCE_RULES,
  SMALL_CREATOR_FOLLOWER_LIMIT,
} from "@/lib/intelligence/performance-proof";
import type {
  PerformanceQualification,
  QualifiedPerformanceSource,
  RelevanceEvaluatedPost,
} from "@/lib/intelligence/types";

const HOUR_MS = 3_600_000;
const HISTORY_WINDOW_MS = 30 * 24 * HOUR_MS;
type AuthorVerification = PerformanceQualification["authorVerification"];

type ObservedPost = Pick<RelevanceEvaluatedPost,
  "externalId" | "authorUsername" | "canonicalUrl" | "citationUrl" |
  "publishedAt" | "metricsObservedAt" | "contentFormat" | "postType" |
  "impressions" | "likes" | "reposts" | "replies" | "quotes" | "bookmarks"
> & { authorVerification?: AuthorVerification };

type QualificationOptions = {
  audience?: "any" | "smaller";
  maxAuthorLookups?: number;
  timeoutMs?: number;
  now?: number;
};

function observedPostAge(post: ObservedPost, now: number) {
  const publishedAt = Date.parse(post.publishedAt);
  const observedAt = Date.parse(post.metricsObservedAt ?? "");
  return publishedAt < observedAt && observedAt <= now ? observedAt - publishedAt : null;
}

function verifyAuthor(post: ObservedPost): AuthorVerification | null {
  if (post.canonicalUrl !== post.citationUrl) return null;
  const citation = parsePerformancePostLink(post.citationUrl);
  if (!citation || citation.id !== post.externalId) return null;
  if (citation.author === post.authorUsername.toLowerCase()) return "named_citation";
  if (citation.author === null && post.authorVerification === "handle_scoped_timeline") {
    return "handle_scoped_timeline";
  }
  return null;
}

function qualifyPost(
  target: RelevanceEvaluatedPost & Pick<ObservedPost, "authorVerification">,
  history: readonly ObservedPost[],
  now: number,
  audience: QualificationOptions["audience"],
): { proof: PerformanceQualification | null; canCheckCreator: boolean } {
  const rejected = { proof: null, canCheckCreator: false };
  const followers = isObservedCount(target.authorFollowersCount) ? target.authorFollowersCount : null;
  const targetAge = observedPostAge(target, now);
  if (!target.satisfiesObjective || target.relevanceScore < 60 ||
      (target.relevanceLevel !== "central" && target.relevanceLevel !== "supporting") ||
      !targetAge || !target.metricsObservedAt || !hasConsistentPerformanceCounts(target) ||
      !hasEligiblePerformanceReach(target) ||
      (audience === "smaller" && followers !== null && followers > SMALL_CREATOR_FOLLOWER_LIMIT) ||
      !PERFORMANCE_METRICS.some((metric) =>
        (getPerformanceCount(target, metric) ?? 0) >= PERFORMANCE_RULES[metric].relativeFloor
      )) return rejected;

  const author = target.authorUsername.toLowerCase();
  const citation = parsePerformancePostLink(target.citationUrl);
  if (!citation || target.canonicalUrl !== target.citationUrl || citation.id !== target.externalId ||
      (citation.author !== null && citation.author !== author)) return rejected;
  const authorVerification = verifyAuthor(target);
  if (!authorVerification || (audience === "smaller" && followers === null)) {
    return { proof: null, canCheckCreator: true };
  }
  const targetPublishedAt = Date.parse(target.publishedAt);
  const maxAge = targetAge + Math.max(4 * HOUR_MS, targetAge / 2);
  const comparable = new Map<string, { post: ObservedPost; age: number }>();
  for (const post of history) {
    const age = observedPostAge(post, now);
    const publication = Date.parse(post.publishedAt);
    if (post.externalId === target.externalId || comparable.has(post.externalId) ||
        post.authorUsername.toLowerCase() !== author || !verifyAuthor(post) ||
        post.contentFormat !== target.contentFormat || post.postType !== target.postType ||
        publication >= targetPublishedAt || targetPublishedAt - publication > HISTORY_WINDOW_MS ||
        age === null || age < targetAge || age > maxAge || !hasConsistentPerformanceCounts(post)) continue;
    comparable.set(post.externalId, { post, age });
  }

  const commonProof = {
    version: PERFORMANCE_QUALIFICATION_VERSION,
    observedAt: target.metricsObservedAt,
    authorUsername: target.authorUsername,
    authorVerification,
    postId: target.externalId,
  } as const;
  let knownMedian = false;
  for (const metric of PERFORMANCE_METRICS) {
    const value = getPerformanceCount(target, metric);
    const floor = PERFORMANCE_RULES[metric].relativeFloor;
    if (value === null) continue;
    const samples = [...comparable.values()].flatMap(({ post, age }) => {
      const reading = getPerformanceCount(post, metric);
      return reading === null ? [] : [{ reading, age, url: post.canonicalUrl }];
    }).sort((a, b) => a.reading - b.reading);
    if (samples.length < MINIMUM_COMPARABLE_POSTS) continue;
    const median = (samples[Math.floor((samples.length - 1) / 2)]!.reading +
      samples[Math.ceil((samples.length - 1) / 2)]!.reading) / 2;
    if (median <= 0) continue;
    knownMedian = true;
    const multiple = value / median;
    if (value < floor || multiple < MINIMUM_BASELINE_MULTIPLE) continue;
    return {
      proof: {
        ...commonProof,
        metric,
        value,
        floor,
        followers,
        method: "creator_baseline",
        comparator: {
          median,
          multiple: Number(multiple.toFixed(2)),
          sampleSize: samples.length,
          sourceUrls: samples.map((sample) => sample.url),
          minAgeHours: Math.min(...samples.map((sample) => sample.age)) / HOUR_MS,
          maxAgeHours: Math.max(...samples.map((sample) => sample.age)) / HOUR_MS,
        },
      },
      canCheckCreator: false,
    };
  }
  if (knownMedian) return rejected;
  if (followers !== null && followers <= SMALL_CREATOR_FOLLOWER_LIMIT) {
    for (const metric of PERFORMANCE_METRICS) {
      const value = getPerformanceCount(target, metric);
      const { absoluteFloor: floor, audienceRatio } = PERFORMANCE_RULES[metric];
      if (value === null || value < floor || value < Math.ceil(followers * audienceRatio)) continue;
      return {
        proof: { ...commonProof, metric, value, floor, followers, method: "absolute_threshold" },
        canCheckCreator: false,
      };
    }
  }
  return { proof: null, canCheckCreator: true };
}

function mapTimelinePost(post: NormalizedPost): ObservedPost {
  const { impressions, likes, reposts, replies, quotes, bookmarks, observedAt } = post.metrics;
  return {
    externalId: post.externalId,
    authorUsername: post.authorUsername,
    canonicalUrl: post.canonicalUrl,
    citationUrl: post.provenance.citationUrl,
    publishedAt: post.publishedAt,
    metricsObservedAt: observedAt,
    contentFormat: post.contentFormat,
    postType: post.postType,
    impressions,
    likes,
    reposts,
    replies,
    quotes,
    bookmarks,
    authorVerification: "handle_scoped_timeline",
  };
}

async function loadIndexedCreatorHistory(
  db: SupabaseClient,
  authors: string[],
  since: string,
): Promise<ObservedPost[]> {
  const { data, error } = await db.from("profiles")
    .select(`username_lower, posts(external_id, canonical_url, provenance, published_at, content_format, post_type,
      latest_metrics_observed_at, latest_impressions, latest_likes, latest_reposts, latest_replies,
      latest_quotes, latest_bookmarks)`)
    .in("username_lower", authors)
    .eq("deletion_state", "active")
    .eq("is_protected", false)
    .eq("posts.deletion_state", "active")
    .eq("posts.provenance->>provider", "xai_grok")
    .not("posts.provenance->>citationUrl", "is", null)
    .gte("posts.published_at", since)
    .order("published_at", { referencedTable: "posts", ascending: false })
    .limit(20, { referencedTable: "posts" });
  if (error) throw error;
  return (data ?? []).flatMap((row) => (row.posts ?? []).map((post) => ({
    externalId: post.external_id,
    authorUsername: row.username_lower,
    canonicalUrl: post.canonical_url,
    citationUrl: post.provenance?.citationUrl,
    publishedAt: post.published_at,
    metricsObservedAt: post.latest_metrics_observed_at ?? undefined,
    contentFormat: post.content_format,
    postType: post.post_type,
    impressions: post.latest_impressions,
    likes: post.latest_likes,
    reposts: post.latest_reposts,
    replies: post.latest_replies,
    quotes: post.latest_quotes,
    bookmarks: post.latest_bookmarks,
  })));
}

function failedTimelineUsage(error: unknown, elapsedMs: number): ProviderUsageEvent {
  return {
    provider: "xai_grok",
    endpoint: "/v1/responses#x_search",
    operation: "xai_performance_creator_history_failed",
    requestCount: 1,
    recordsReturned: 0,
    latencyMs: elapsedMs,
    httpStatus: error instanceof ProviderError ? error.status : 0,
    rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
    estimatedCostUsd: 0,
  };
}

export async function qualifyExceptionalPerformance(
  sources: readonly RelevanceEvaluatedPost[],
  options: QualificationOptions = {},
): Promise<{
  qualified: QualifiedPerformanceSource[];
  unqualifiedCount: number;
  usage: ProviderUsageEvent[];
}> {
  const unqualified = { qualified: [], unqualifiedCount: sources.length, usage: [] };
  const now = options.now ?? Date.now();
  const db = createServiceRoleClient();
  if (!sources.length || !db) return unqualified;
  const authors = [...new Set(sources.map((post) => post.authorUsername.toLowerCase()))];
  let indexed: ObservedPost[];
  try {
    const since = new Date(now - 2 * HISTORY_WINDOW_MS).toISOString();
    indexed = await loadIndexedCreatorHistory(db, authors, since);
  } catch {
    // An unread historical baseline cannot support an absolute comparison.
    return unqualified;
  }

  const makeTarget = (source: RelevanceEvaluatedPost) => ({
    ...source,
    authorVerification: isQualifiedPerformanceSource(source)
      ? source.performanceQualification.authorVerification
      : undefined,
  });
  const evaluations = sources.map((source) =>
    qualifyPost(makeTarget(source), [...indexed, ...sources], now, options.audience)
  );
  const needsHistory = sources.filter((_, index) => evaluations[index]?.canCheckCreator);
  const maxLookups = Math.max(0, Math.min(3, options.maxAuthorLookups ?? 2));
  const lookupAuthors = [...new Set(needsHistory.map((source) => source.authorUsername.toLowerCase()))]
    .slice(0, maxLookups);
  const providerUsages: ProviderUsageEvent[] = [];
  const freshHistory = new Map<string, { posts: ObservedPost[]; followers: number | null }>();

  if (lookupAuthors.length && await assertCollectionAllowed().then(() => true, () => false)) {
    const provider = getSocialDataProvider("x");
    const timeoutMs = Math.max(1_000, Math.min(options.timeoutMs ?? 12_000, 24_000));
    const results = await Promise.all(lookupAuthors.map(async (author) => {
      const targets = needsHistory.filter((source) => source.authorUsername.toLowerCase() === author);
      const latestTarget = Math.max(...targets.map((source) => Date.parse(source.publishedAt)));
      const started = Date.now();
      try {
        const timeline = await provider.getUserTimeline(`handle:${author}`, {
          maxResults: 12,
          startTime: new Date(latestTarget - HISTORY_WINDOW_MS).toISOString(),
          endTime: new Date(latestTarget).toISOString(),
          anchorPostIds: targets.map((source) => source.externalId),
          timeoutMs,
        });
        return {
          author,
          posts: timeline.posts.filter((post) => post.authorUsername.toLowerCase() === author)
            .map(mapTimelinePost),
          followers: timeline.profile?.username.toLowerCase() === author
            ? timeline.profile.followersCount : null,
          usage: { ...timeline.usage, operation: "xai_performance_creator_history" },
        };
      } catch (error) {
        return { author, posts: [], followers: null, usage: failedTimelineUsage(error, Date.now() - started) };
      }
    }));
    providerUsages.push(...results.map((result) => result.usage));
    const ids = [...new Set(results.flatMap((result) => result.posts.map((post) => post.externalId)))];
    if (ids.length > 0) {
      const { data, error } = await db.from("posts")
        .select("external_id, deletion_state, profiles!inner(deletion_state, is_protected)")
        .in("external_id", ids);
      if (!error) {
        const removedIds = new Set((data ?? []).flatMap((row) => {
          const author = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
          return row.deletion_state !== "active" || author?.is_protected || author?.deletion_state !== "active"
            ? [row.external_id] : [];
        }));
        for (const result of results) {
          freshHistory.set(result.author, {
            posts: result.posts.filter((post) => !removedIds.has(post.externalId)),
            followers: result.followers,
          });
        }
      }
    }
  }

  const qualified = sources.flatMap((source, index): QualifiedPerformanceSource[] => {
    const initial = evaluations[index];
    if (initial?.proof) return [{ ...source, performanceQualification: initial.proof }];
    const timeline = freshHistory.get(source.authorUsername.toLowerCase());
    if (!initial?.canCheckCreator || !timeline) return [];
    const originalTarget = makeTarget(source);
    const confirmed = timeline.posts.find((post) => post.externalId === source.externalId && verifyAuthor(post));
    const target = {
      ...originalTarget,
      // A neutral citation needs the same post from a handle-scoped retrieval.
      authorVerification: verifyAuthor(originalTarget) ??
        (confirmed ? "handle_scoped_timeline" as const : undefined),
      authorFollowersCount: isObservedCount(timeline.followers)
        ? Math.max(source.authorFollowersCount ?? 0, timeline.followers)
        : source.authorFollowersCount,
    };
    const evaluation = qualifyPost(
      target, [...timeline.posts, ...indexed, ...sources], options.now ?? Date.now(), options.audience
    );
    return evaluation.proof ? [{ ...target, performanceQualification: evaluation.proof }] : [];
  });
  return { qualified, unqualifiedCount: sources.length - qualified.length, usage: providerUsages };
}
