import type {
  PerformanceMetric,
  PerformanceQualification,
  QualifiedPerformanceSource,
  RelevanceEvaluatedPost,
} from "@/lib/intelligence/types";

export const PERFORMANCE_QUALIFICATION_VERSION = 1;
export const SMALL_CREATOR_FOLLOWER_LIMIT = 25_000;
export const MINIMUM_COMPARABLE_POSTS = 3;
export const MINIMUM_BASELINE_MULTIPLE = 3;
export const PERFORMANCE_RULES = {
  views: { relativeFloor: 1_000, absoluteFloor: 10_000, audienceRatio: 3 },
  likes: { relativeFloor: 100, absoluteFloor: 500, audienceRatio: 0.05 },
  reposts: { relativeFloor: 30, absoluteFloor: 100, audienceRatio: 0.02 },
} as const;
export const PERFORMANCE_METRICS: readonly PerformanceMetric[] = ["views", "likes", "reposts"];

type PerformanceCounts = Pick<RelevanceEvaluatedPost, "impressions" | "likes" | "reposts">;

export function isObservedCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function getPerformanceCount(counts: PerformanceCounts, metric: PerformanceMetric) {
  const value = metric === "views" ? counts.impressions : counts[metric];
  return isObservedCount(value) ? value : null;
}

export function hasConsistentPerformanceCounts(
  counts: PerformanceCounts & Partial<Pick<RelevanceEvaluatedPost, "replies" | "quotes" | "bookmarks">>
) {
  const views = getPerformanceCount(counts, "views");
  return views === null ||
    [counts.likes, counts.reposts, counts.replies, counts.quotes, counts.bookmarks]
      .every((count) => !isObservedCount(count) || count <= views);
}

export function hasEligiblePerformanceReach(counts: PerformanceCounts) {
  const views = getPerformanceCount(counts, "views");
  return views === null || views >= PERFORMANCE_RULES.views.relativeFloor;
}

export function parsePerformancePostLink(link: unknown) {
  if (typeof link !== "string") return null;
  const match = /^https:\/\/x\.com\/(i\/web|[a-z0-9_]{1,15})\/status\/([1-9]\d{4,18})$/i.exec(link);
  if (!match?.[1] || !match[2]) return null;
  const name = match[1].toLowerCase();
  return { id: match[2], author: name === "i" || name === "i/web" ? null : name };
}

export function isPerformanceQualification(value: unknown): value is PerformanceQualification {
  if (!value || typeof value !== "object") return false;
  const proof = value as Partial<PerformanceQualification>;
  if (proof.version !== PERFORMANCE_QUALIFICATION_VERSION ||
      !proof.metric || !PERFORMANCE_METRICS.includes(proof.metric) ||
      !isObservedCount(proof.value) || !isObservedCount(proof.floor) || proof.value < proof.floor ||
      typeof proof.observedAt !== "string" || !Number.isFinite(Date.parse(proof.observedAt)) ||
      typeof proof.authorUsername !== "string" || !/^[a-z0-9_]{1,15}$/i.test(proof.authorUsername) ||
      typeof proof.postId !== "string" || !/^[1-9]\d{4,18}$/.test(proof.postId) ||
      (proof.authorVerification !== "named_citation" && proof.authorVerification !== "handle_scoped_timeline" &&
        proof.authorVerification !== "exact_id_named_citation" && proof.authorVerification !== "exact_id_corroborated") ||
      (proof.followers !== null && !isObservedCount(proof.followers))) return false;
  if (proof.authorVerification === "exact_id_named_citation") {
    const named = parsePerformancePostLink(proof.authorCitationUrl);
    if (named?.id !== proof.postId || named.author !== proof.authorUsername.toLowerCase()) return false;
  }
  if (proof.authorVerification === "exact_id_corroborated") {
    const citation = parsePerformancePostLink(proof.authorCitationUrl);
    if (citation?.id !== proof.postId ||
        (citation.author !== null && citation.author !== proof.authorUsername.toLowerCase()) ||
        !isObservedCount(proof.authorCorroboration?.nativePostsFetched) ||
        proof.authorCorroboration.nativePostsFetched < 1 ||
        !isObservedCount(proof.authorCorroboration.matchedTextChars) ||
        proof.authorCorroboration.matchedTextChars < 24) return false;
  }
  if (proof.followerObservation && (proof.followerObservation.method !== "native_profile_lookup" ||
      typeof proof.followerObservation.observedAt !== "string" ||
      !Number.isFinite(Date.parse(proof.followerObservation.observedAt)) ||
      !isObservedCount(proof.followers))) return false;

  const rule = PERFORMANCE_RULES[proof.metric];
  if (proof.method === "absolute_threshold") {
    return isObservedCount(proof.followers) && proof.followers <= SMALL_CREATOR_FOLLOWER_LIMIT &&
      proof.floor === rule.absoluteFloor && proof.value >= Math.ceil(proof.followers * rule.audienceRatio) &&
      proof.comparator === undefined;
  }

  const sample = proof.comparator;
  if (proof.method !== "creator_baseline" || !sample || proof.floor !== rule.relativeFloor ||
      !Number.isFinite(sample.median) || sample.median <= 0 ||
      !Number.isFinite(sample.multiple) || sample.multiple < MINIMUM_BASELINE_MULTIPLE ||
      proof.value / sample.median < MINIMUM_BASELINE_MULTIPLE ||
      Math.abs(proof.value / sample.median - sample.multiple) >= 0.0051 ||
      !Number.isInteger(sample.sampleSize) || sample.sampleSize < MINIMUM_COMPARABLE_POSTS ||
      !Number.isFinite(sample.minAgeHours) || !Number.isFinite(sample.maxAgeHours) ||
      sample.minAgeHours <= 0 || sample.maxAgeHours < sample.minAgeHours ||
      !Array.isArray(sample.sourceUrls) || sample.sourceUrls.length !== sample.sampleSize) return false;
  const links = sample.sourceUrls.map(parsePerformancePostLink);
  return links.every((link) => link && link.id !== proof.postId &&
    (link.author === null || link.author === proof.authorUsername?.toLowerCase())) &&
    new Set(links.map((link) => link?.id)).size === sample.sampleSize;
}

export function isPerformanceProofForPost(
  input: PerformanceCounts & {
    qualification: unknown;
    canonicalUrl: string;
    citationUrl: string | undefined;
    authorUsername: string;
    observedAt: string | null | undefined;
  }
): boolean {
  const proof = input.qualification;
  if (!isPerformanceQualification(proof) || input.canonicalUrl !== input.citationUrl ||
      typeof input.authorUsername !== "string" ||
      proof.authorUsername.toLowerCase() !== input.authorUsername.toLowerCase() ||
      !input.observedAt || Date.parse(proof.observedAt) !== Date.parse(input.observedAt) ||
      getPerformanceCount(input, proof.metric) !== proof.value ||
      !hasConsistentPerformanceCounts(input) || !hasEligiblePerformanceReach(input)) return false;
  const link = parsePerformancePostLink(input.canonicalUrl);
  return link?.id === proof.postId && (
    link.author === input.authorUsername.toLowerCase() ||
    (link.author === null && proof.authorVerification !== "named_citation")
  );
}

export function isQualifiedPerformanceSource(
  source: RelevanceEvaluatedPost
): source is QualifiedPerformanceSource {
  return source.satisfiesObjective && source.relevanceScore >= 60 &&
    (source.relevanceLevel === "central" || source.relevanceLevel === "supporting") &&
    source.externalId === source.performanceQualification?.postId &&
    isPerformanceProofForPost({
      ...source,
      qualification: source.performanceQualification,
      citationUrl: source.citationUrl,
      observedAt: source.metricsObservedAt,
    });
}
