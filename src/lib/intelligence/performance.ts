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
> & { authorVerification?: AuthorVerification; authorCitationUrl?: string;
  authorCorroboration?: PerformanceQualification["authorCorroboration"] };

type QualificationOptions = {
  audience?: "any" | "smaller";
  maxAuthorLookups?: number;
  timeoutMs?: number;
  now?: number;
  excludeLookupAuthors?: ReadonlySet<string>;
  attemptedStatusIds?: ReadonlySet<string>;
  authorRechecks?: ReadonlyMap<string, AuthorRecheck>;
};

interface AuthorRecheck {
  postId: string;
  sourceAuthor: string;
  sourceUrl: string;
  sourceText: string;
  authorCitationUrl: string;
  authorCorroboration: NonNullable<PerformanceQualification["authorCorroboration"]>;
}

type QualificationGap =
  | "metricFloor"
  | "audienceUnverified"
  | "authorUnverified"
  | "comparisonUnavailable"
  | "notExceptional"
  | "checkUnavailable";

type QualificationDiagnostics = Record<QualificationGap, number>;
type Evaluation = {
  proof: PerformanceQualification | null;
  canCheckCreator: boolean;
  gap?: QualificationGap;
};

function hasAbsoluteScale(source: RelevanceEvaluatedPost) {
  return PERFORMANCE_METRICS.some((metric) =>
    (getPerformanceCount(source, metric) ?? 0) >= PERFORMANCE_RULES[metric].absoluteFloor
  );
}

function matchingVerbatimCharacters(first: string, second: string): number {
  const normalize = (text: string) => text.normalize("NFC").trim().replace(/\s+/gu, " ");
  const a = normalize(first);
  const b = normalize(second);
  if (a === b) return a.length >= 24 && a.split(" ").length >= 4 ? a.length : 0;

  // Native search can return part of a long post. Require a substantial exact prefix.
  const excerpts = [a, b].map((text) => text.replace(/(?:\u2026|\.{3})$/u, "").trim());
  const shorter = excerpts[0]!.length <= excerpts[1]!.length ? excerpts[0]! : excerpts[1]!;
  const longer = excerpts[0]!.length > excerpts[1]!.length ? excerpts[0]! : excerpts[1]!;
  return shorter.length >= 48 && shorter.split(" ").length >= 8 && longer.startsWith(shorter)
    ? shorter.length : 0;
}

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
  if (citation.author === null && post.authorVerification === "exact_id_named_citation") {
    const namedCitation = parsePerformancePostLink(post.authorCitationUrl);
    if (namedCitation?.id === post.externalId && namedCitation.author === post.authorUsername.toLowerCase()) {
      return "exact_id_named_citation";
    }
  }
  if (citation.author === null && post.authorVerification === "exact_id_corroborated") {
    const rechecked = parsePerformancePostLink(post.authorCitationUrl);
    if (rechecked?.id === post.externalId &&
        (rechecked.author === null || rechecked.author === post.authorUsername.toLowerCase()) &&
        post.authorCorroboration && post.authorCorroboration.nativePostsFetched > 0 &&
        post.authorCorroboration.matchedTextChars >= 24) return "exact_id_corroborated";
  }
  return null;
}

function qualifyPost(
  target: RelevanceEvaluatedPost & Pick<ObservedPost, "authorVerification" | "authorCitationUrl" | "authorCorroboration"> &
    Pick<PerformanceQualification, "followerObservation">,
  history: readonly ObservedPost[],
  now: number,
  audience: QualificationOptions["audience"],
): Evaluation {
  const rejected = { proof: null, canCheckCreator: false };
  const followers = isObservedCount(target.authorFollowersCount) ? target.authorFollowersCount : null;
  const targetAge = observedPostAge(target, now);
  if (!target.satisfiesObjective || target.relevanceScore < 60 ||
      (target.relevanceLevel !== "central" && target.relevanceLevel !== "supporting") ||
      !targetAge || !target.metricsObservedAt || !hasConsistentPerformanceCounts(target) ||
      !hasEligiblePerformanceReach(target) ||
      !PERFORMANCE_METRICS.some((metric) =>
        (getPerformanceCount(target, metric) ?? 0) >= PERFORMANCE_RULES[metric].relativeFloor
      )) return { ...rejected, gap: "metricFloor" };
  if (audience === "smaller" && followers !== null && followers > SMALL_CREATOR_FOLLOWER_LIMIT) {
    return { ...rejected, gap: "notExceptional" };
  }

  const author = target.authorUsername.toLowerCase();
  const citation = parsePerformancePostLink(target.citationUrl);
  if (!citation || target.canonicalUrl !== target.citationUrl || citation.id !== target.externalId ||
      (citation.author !== null && citation.author !== author)) return { ...rejected, gap: "authorUnverified" };
  const authorVerification = verifyAuthor(target);
  if (!authorVerification) return { proof: null, canCheckCreator: true, gap: "authorUnverified" };
  if (audience === "smaller" && followers === null) {
    return { proof: null, canCheckCreator: true, gap: "audienceUnverified" };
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
    ...(target.authorCitationUrl ? { authorCitationUrl: target.authorCitationUrl } : {}),
    ...(target.authorCorroboration ? { authorCorroboration: target.authorCorroboration } : {}),
    postId: target.externalId,
    ...(target.followerObservation ? { followerObservation: target.followerObservation } : {}),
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
  if (knownMedian) return { ...rejected, gap: "notExceptional" };
  if (followers !== null && followers <= SMALL_CREATOR_FOLLOWER_LIMIT) {
    for (const metric of PERFORMANCE_METRICS) {
      const value = getPerformanceCount(target, metric);
      const { absoluteFloor: floor, audienceRatio } = PERFORMANCE_RULES[metric];
      if (value === null || value < floor || value < Math.ceil(followers * audienceRatio)) continue;
      return {
        proof: { ...commonProof, metric, value, floor, followers, method: "absolute_threshold" },
        canCheckCreator: true,
      };
    }
  }
  return {
    proof: null,
    canCheckCreator: true,
    gap: followers === null && hasAbsoluteScale(target) ? "audienceUnverified" : "comparisonUnavailable",
  };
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

function failedQualificationUsage(
  error: unknown,
  elapsedMs: number,
  operation: "creator_history" | "audience_lookup" | "author_recheck",
): ProviderUsageEvent {
  return {
    provider: "xai_grok",
    endpoint: operation === "audience_lookup" ? "/v1/responses#x_user_search"
      : operation === "author_recheck" ? "/v1/responses#x_thread_fetch" : "/v1/responses#x_search",
    operation: `xai_performance_${operation}_failed`,
    requestCount: 1,
    recordsReturned: 0,
    latencyMs: elapsedMs,
    httpStatus: error instanceof ProviderError ? error.status : 0,
    rateLimit: { limit: null, remaining: null, resetAtIso: null, retryAfterSeconds: null },
    estimatedCostUsd: 0,
  };
}

async function checkKnownRemovals(db: SupabaseClient, ids: string[]): Promise<Set<string> | null> {
  const { data, error } = await db.from("posts")
    .select("external_id, deletion_state, profiles!inner(deletion_state, is_protected)")
    .in("external_id", ids);
  if (error) return null;
  return new Set((data ?? []).flatMap((row) => {
    const author = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return row.deletion_state !== "active" || author?.is_protected || author?.deletion_state !== "active"
      ? [row.external_id] : [];
  }));
}

export async function qualifyExceptionalPerformance(
  sources: readonly RelevanceEvaluatedPost[],
  options: QualificationOptions = {},
): Promise<{
  qualified: QualifiedPerformanceSource[];
  unqualifiedCount: number;
  usage: ProviderUsageEvent[];
  lookupAuthors: string[];
  attemptedStatusIds: string[];
  authorRechecks: AuthorRecheck[];
  vetoedPostIds: string[];
  diagnostics: QualificationDiagnostics;
}> {
  const diagnostics: QualificationDiagnostics = {
    metricFloor: 0, audienceUnverified: 0, authorUnverified: 0,
    comparisonUnavailable: 0, notExceptional: 0, checkUnavailable: 0,
  };
  const unqualified = {
    qualified: [], unqualifiedCount: sources.length, usage: [], lookupAuthors: [],
    attemptedStatusIds: [], authorRechecks: [], vetoedPostIds: [], diagnostics,
  };
  const now = options.now ?? Date.now();
  const db = createServiceRoleClient();
  if (!sources.length || !db) {
    diagnostics.checkUnavailable = sources.length;
    return unqualified;
  }
  const authors = [...new Set(sources.map((post) => post.authorUsername.toLowerCase()))];
  let indexed: ObservedPost[];
  try {
    const since = new Date(now - 2 * HISTORY_WINDOW_MS).toISOString();
    indexed = await loadIndexedCreatorHistory(db, authors, since);
  } catch {
    // An unread historical baseline cannot support an absolute comparison.
    diagnostics.checkUnavailable = sources.length;
    return unqualified;
  }

  const makeTarget = (source: RelevanceEvaluatedPost) => {
    const proof = isQualifiedPerformanceSource(source) ? source.performanceQualification : undefined;
    const previous = options.authorRechecks?.get(source.externalId);
    const recheck = previous && previous.postId === source.externalId &&
      previous.sourceAuthor === source.authorUsername.toLowerCase() &&
      previous.sourceUrl === source.canonicalUrl && previous.sourceText === source.text ? previous : undefined;
    return {
      ...source,
      authorVerification: proof?.authorVerification ?? (recheck ? "exact_id_corroborated" as const : undefined),
      authorCitationUrl: proof?.authorCitationUrl ?? recheck?.authorCitationUrl,
      authorCorroboration: proof?.authorCorroboration ?? recheck?.authorCorroboration,
      followerObservation: proof?.followerObservation,
    };
  };
  const evaluations = sources.map((source) =>
    qualifyPost(makeTarget(source), [...indexed, ...sources], now, options.audience)
  );
  const eligibleForLookup = sources.filter((source, index) => evaluations[index]?.canCheckCreator &&
    !options.excludeLookupAuthors?.has(source.authorUsername.toLowerCase()));
  const provisionalIds = new Set(sources.filter((_, index) =>
    evaluations[index]?.proof?.method === "absolute_threshold"
  ).map((source) => source.externalId));
  const provisional = eligibleForLookup.find((source) => provisionalIds.has(source.externalId));
  const needsHistory = eligibleForLookup.filter((source) => !provisionalIds.has(source.externalId));
  const maxLookups = Math.max(0, Math.min(3, options.maxAuthorLookups ?? 2));
  const audienceCandidates = needsHistory.filter((source) => source.authorFollowersCount === null &&
    hasAbsoluteScale(source));
  const audienceCandidate = audienceCandidates.find((source) => verifyAuthor(makeTarget(source))) ??
    (maxLookups > 1 ? audienceCandidates[0] : undefined);
  const profileAuthor = audienceCandidate?.authorUsername.toLowerCase();
  const profileNeedsTimeline = audienceCandidate && verifyAuthor(makeTarget(audienceCandidate)) === null;
  const remainingSlots = Math.max(0, maxLookups - Number(Boolean(profileAuthor)));
  const neutral = sources.filter((source, index) => evaluations[index]?.canCheckCreator &&
    hasAbsoluteScale(source) && !options.attemptedStatusIds?.has(source.externalId) &&
    !verifyAuthor(makeTarget(source)));
  const directlyPromising = neutral.filter((source) => {
    if (source.authorFollowersCount === null) return source.authorUsername.toLowerCase() === profileAuthor;
    const followers = source.authorFollowersCount;
    return followers <= SMALL_CREATOR_FOLLOWER_LIMIT && PERFORMANCE_METRICS.some((metric) => {
      const { absoluteFloor, audienceRatio } = PERFORMANCE_RULES[metric];
      return (getPerformanceCount(source, metric) ?? 0) >=
        Math.max(absoluteFloor, Math.ceil(followers * audienceRatio));
    });
  });
  const canCompareIndexed = options.audience !== "smaller" && neutral.some((source) =>
    indexed.filter((sample) => sample.authorUsername.toLowerCase() === source.authorUsername.toLowerCase() &&
      sample.contentFormat === source.contentFormat && sample.postType === source.postType).length >= MINIMUM_COMPARABLE_POSTS
  );
  const recheckTargets: RelevanceEvaluatedPost[] = [];
  if (remainingSlots > 0 && (maxLookups > 1 || directlyPromising.length > 0 || canCompareIndexed)) {
    const seenAuthors = new Set<string>();
    for (const source of [...directlyPromising, ...neutral]) {
      const author = source.authorUsername.toLowerCase();
      if (seenAuthors.has(author)) continue;
      seenAuthors.add(author);
      recheckTargets.push(source);
      if (recheckTargets.length === 4) break;
    }
  }
  const timelineTargets = provisional ? [provisional, ...needsHistory] : needsHistory;
  const historyPriority = recheckTargets.filter((source) =>
    source.authorFollowersCount === null && source.authorUsername.toLowerCase() !== profileAuthor
  );
  const preferredTimelines = provisional ? [provisional, ...historyPriority] : historyPriority;
  const timelineAuthors = [...new Set([...preferredTimelines, ...timelineTargets]
    .map((source) => source.authorUsername.toLowerCase()))]
    .filter((author) => author !== profileAuthor || profileNeedsTimeline)
    .slice(0, remainingSlots - Number(recheckTargets.length > 0));
  const providerUsages: ProviderUsageEvent[] = [];
  const lookupAuthors = new Set<string>();
  const attemptedStatusIds: string[] = [];
  const observedFollowers = new Map<string, { count: number; observedAt: string }>();
  const freshHistory = new Map<string, { posts: ObservedPost[]; followers: number | null }>();
  const corroboratedAuthors = new Map<string, AuthorRecheck>();

  if (maxLookups && (profileAuthor || timelineAuthors.length || recheckTargets.length) &&
      await assertCollectionAllowed().then(() => true, () => false)) {
    const provider = getSocialDataProvider("x");
    const timeoutMs = Math.max(1_000, Math.min(options.timeoutMs ?? 12_000, 24_000));
    const deadline = Date.now() + timeoutMs;
    const corroborateAuthors = (async () => {
      if (!recheckTargets.length) return;
      const targetsById = new Map(recheckTargets.map((source) => [source.externalId, source]));
      const removed = await checkKnownRemovals(db, [...targetsById.keys()]).catch(() => null);
      if (!removed) return;
      const ids = [...targetsById.keys()].filter((id) => !removed.has(id));
      const remaining = deadline - Date.now();
      if (!ids.length || remaining < 1_000) return;
      attemptedStatusIds.push(...ids);
      const started = Date.now();
      try {
        // Pass only IDs so the second retrieval cannot copy the first model's attribution or text.
        const batch = await provider.batchLookupPosts(ids, { timeoutMs: remaining });
        providerUsages.push({ ...batch.usage, operation: "xai_performance_author_recheck" });
        const nativePostsFetched = batch.nativePostsFetched;
        if (!isObservedCount(nativePostsFetched) || nativePostsFetched === 0) return;
        for (const post of batch.posts) {
          const target = targetsById.get(post.externalId);
          if (!target || removed.has(post.externalId) || post.canonicalUrl !== post.provenance.citationUrl ||
              typeof post.text !== "string") continue;
          const author = target.authorUsername.toLowerCase();
          const citation = parsePerformancePostLink(post.provenance.citationUrl);
          const matchedTextChars = matchingVerbatimCharacters(target.text, post.text);
          if (citation?.id === target.externalId && (citation.author === null || citation.author === author) &&
              post.authorUsername.toLowerCase() === author && matchedTextChars > 0) {
            corroboratedAuthors.set(target.externalId, {
              postId: target.externalId,
              sourceAuthor: author,
              sourceUrl: target.canonicalUrl,
              sourceText: target.text,
              authorCitationUrl: post.canonicalUrl,
              authorCorroboration: { nativePostsFetched, matchedTextChars },
            });
          }
        }
      } catch (error) {
        providerUsages.push(failedQualificationUsage(error, Date.now() - started, "author_recheck"));
      }
    })();
    const measureAudience = (async () => {
      if (!profileAuthor) return;
      lookupAuthors.add(profileAuthor);
      const started = Date.now();
      try {
        const { profile, usage } = await provider.lookupProfileByUsername(profileAuthor, {
          timeoutMs: Math.min(15_000, timeoutMs),
          requireNativeEvidence: true,
        });
        providerUsages.push({ ...usage, operation: "xai_performance_audience_lookup" });
        if (profile?.username.toLowerCase() === profileAuthor && !profile.isProtected &&
            profile.provenance.provider === "xai_grok" &&
            isObservedCount(profile.followersCount) && Number.isFinite(Date.parse(profile.observedAt))) {
          observedFollowers.set(profileAuthor, { count: profile.followersCount, observedAt: profile.observedAt });
        }
      } catch (error) {
        providerUsages.push(failedQualificationUsage(error, Date.now() - started, "audience_lookup"));
      }
    })();
    const [, , results] = await Promise.all([measureAudience, corroborateAuthors, Promise.all(timelineAuthors.map(async (author) => {
      lookupAuthors.add(author);
      const targets = timelineTargets.filter((source) => source.authorUsername.toLowerCase() === author);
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
        return {
          author, posts: [], followers: null,
          usage: failedQualificationUsage(error, Date.now() - started, "creator_history"),
        };
      }
    }))]);
    providerUsages.push(...results.map((result) => result.usage));
    const ids = [...new Set(results.flatMap((result) => result.posts.map((post) => post.externalId)))];
    if (ids.length > 0) {
      const removedIds = await checkKnownRemovals(db, ids);
      if (removedIds) {
        for (const result of results) {
          freshHistory.set(result.author, {
            posts: result.posts.filter((post) => !removedIds.has(post.externalId)),
            followers: result.followers,
          });
        }
      }
    }
  }

  const vetoedPostIds: string[] = [];
  const qualified = sources.flatMap((source, index): QualifiedPerformanceSource[] => {
    const initial = evaluations[index];
    const author = source.authorUsername.toLowerCase();
    const timeline = freshHistory.get(author);
    const profile = observedFollowers.get(author);
    const corroboration = corroboratedAuthors.get(source.externalId);
    if (initial?.proof && (initial.proof.method === "creator_baseline" || (!timeline && !profile && !corroboration))) {
      return [{ ...source, performanceQualification: initial.proof }];
    }
    if (!initial?.canCheckCreator || (!timeline && !profile && !corroboration)) {
      if (initial?.gap) diagnostics[initial.gap] += 1;
      return [];
    }
    const originalTarget = makeTarget(source);
    const confirmed = timeline?.posts.find((post) => post.externalId === source.externalId && verifyAuthor(post));
    const followers = [source.authorFollowersCount, timeline?.followers, profile?.count].filter(isObservedCount);
    const authorFollowersCount = followers.length ? Math.max(...followers) : null;
    const target = {
      ...originalTarget,
      // A neutral citation needs an independent author check for this exact status.
      authorVerification: verifyAuthor(originalTarget) ??
        (confirmed ? "handle_scoped_timeline" as const
          : corroboration ? "exact_id_corroborated" as const : undefined),
      authorCitationUrl: corroboration?.authorCitationUrl ?? originalTarget.authorCitationUrl,
      authorCorroboration: corroboration?.authorCorroboration ?? originalTarget.authorCorroboration,
      authorFollowersCount,
      followerObservation: profile && profile.count === authorFollowersCount
        ? { method: "native_profile_lookup" as const, observedAt: profile.observedAt }
        : source.authorFollowersCount === authorFollowersCount ? originalTarget.followerObservation : undefined,
    };
    const evaluation = qualifyPost(
      target, [...(timeline?.posts ?? []), ...indexed, ...sources], options.now ?? Date.now(), options.audience
    );
    if (!evaluation.proof && initial.proof?.method === "absolute_threshold") vetoedPostIds.push(source.externalId);
    if (evaluation.gap) diagnostics[evaluation.gap] += 1;
    return evaluation.proof ? [{ ...target, performanceQualification: evaluation.proof }] : [];
  });
  return {
    qualified, unqualifiedCount: sources.length - qualified.length, usage: providerUsages,
    lookupAuthors: [...lookupAuthors], attemptedStatusIds,
    authorRechecks: [...corroboratedAuthors.values()], vetoedPostIds, diagnostics,
  };
}
