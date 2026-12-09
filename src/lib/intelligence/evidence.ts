import type {
  AdaptiveIntelligenceReport,
  CandidateSourcePost,
  RelevanceEvaluatedPost,
} from "@/lib/intelligence/types";

export function isCitedResearchSource(source: CandidateSourcePost): boolean {
  if (!source.citationUrl || source.citationUrl !== source.canonicalUrl) return false;

  try {
    const citation = new URL(source.citationUrl);
    return citation.protocol === "https:" &&
      citation.hostname === "x.com" &&
      !citation.username &&
      !citation.password &&
      !citation.port &&
      citation.pathname.endsWith(`/status/${source.externalId}`) &&
      /^\/(?:[a-z0-9_]{1,15}|i\/web)\/status\/\d+$/i.test(citation.pathname);
  } catch {
    return false;
  }
}

export function researchWindowHours(prompt: string): number {
  const relative = /\b(?:past|last)\s+(\d{1,2})\s+(hours?|days?|weeks?)\b/i.exec(prompt);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2]!.toLowerCase();
    const multiplier = unit.startsWith("week") ? 168 : unit.startsWith("day") ? 24 : 1;
    return Math.max(1, Math.min(720, amount * multiplier));
  }
  const explicitSourceToday = /\b(last day|past day|on X today|from today|published today|posted today|trending today|what happened today)\b/i.test(prompt);
  const creatingToday = /\b(?:create|write|draft|publish|make|(?:should|can) I post)\b[^.!?]*\btoday\b/i.test(prompt);
  if (explicitSourceToday || (/\btoday\b/i.test(prompt) && !creatingToday)) return 24;
  if (/\b(this month|last month|past month)\b/i.test(prompt)) return 720;
  return 168;
}

export function isWithinResearchWindow(publishedAt: string, hours: number, now = Date.now()): boolean {
  const timestamp = Date.parse(publishedAt);
  return timestamp <= now && timestamp >= now - hours * 3_600_000;
}

export function researchRetrievalTimeoutMs(elapsedMs: number, isFirstRound: boolean): number | null {
  const remaining = 54_000 - elapsedMs;
  const minimum = isFirstRound ? 18_000 : 22_000;
  return remaining >= minimum ? Math.min(26_000, remaining) : null;
}

export function groundCitedFindings<T extends { sourceUrls: string[] }>(
  findings: T[],
  sourcesByUrl: ReadonlyMap<string, RelevanceEvaluatedPost>,
  minimumAuthors = 1
): T[] {
  return findings.flatMap((finding) => {
    const sourceUrls = [...new Set(finding.sourceUrls.filter((url) => sourcesByUrl.has(url)))];
    const authors = new Set(sourceUrls.map((url) => sourcesByUrl.get(url)!.authorUsername.toLowerCase()));
    return authors.size >= minimumAuthors ? [{ ...finding, sourceUrls }] : [];
  });
}

export function hasEnoughEvidence(sources: RelevanceEvaluatedPost[]): boolean {
  return sources.length >= 3 &&
    new Set(sources.map((source) => source.authorUsername.toLowerCase())).size >= 2;
}

export function summarizeObservedMetrics(
  sources: RelevanceEvaluatedPost[]
): AdaptiveIntelligenceReport["performanceEvidence"] {
  const metricFields = [
    ["impressions", "views"],
    ["likes", "likes"],
    ["replies", "replies"],
    ["reposts", "reposts"],
    ["quotes", "quotes"],
    ["bookmarks", "bookmarks"],
  ] as const;
  const observedHighlights = sources.flatMap((source) => {
    const observed = metricFields.flatMap(([field, label]) => {
      const value = source[field];
      return value === null ? [] : [`${value.toLocaleString("en-US")} ${label}`];
    });
    return observed.length ? [`@${source.authorUsername} · ${observed.join(", ")}`] : [];
  });
  const completePosts = sources.filter((source) => metricFields.every(([field]) => source[field] !== null));
  return {
    observedHighlights,
    unavailableMetricsNote: completePosts.length < sources.length
      ? `Some engagement metrics were unavailable for ${sources.length - completePosts.length} of ${sources.length} posts.`
      : "Engagement snapshots reflect the time they were retrieved.",
    whyContentPerformedAiAssessment: "This sample cannot establish why posts performed or how they compare with X overall.",
  };
}
