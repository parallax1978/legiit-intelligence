import type { ContentFormat } from "@/lib/supabase/types";

export const FORMULA_VERSION = "v1.0.0";
export const ENGAGEMENT_DEFINITION_VERSION = "x_v2_non_overlapping_v1";
export const MIN_OUTLIER_SAMPLES = 10;

export interface MetricSnapshotInput {
  observedAt: string;
  impressions: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
  quotes: number | null;
  bookmarks: number | null;
}

export interface ComparablePostSample {
  postId: string;
  publishedAt: string;
  contentFormat: ContentFormat;
  /** Metric observed at a comparable post age (null if historical age snapshot unavailable) */
  ageMatchedImpressions: number | null;
  ageMatchedEngagement: number | null;
  /** Latest lifetime metrics (used ONLY for clearly labeled provisional_lifetime fallback) */
  lifetimeImpressions: number | null;
  lifetimeEngagement: number | null;
}

export interface ComputedEngagement {
  engagementTotal: number | null;
  missingFields: string[];
  definitionVersion: string;
}

/**
 * Default engagement = likes + replies + reposts + quotes (only separately defined, non-overlapping fields).
 * Missing individual metrics stay NULL and are explicitly listed in missingFields; they are NOT silently treated as 0
 * when computing engagement semantics: if all 4 core engagement metrics are null, engagementTotal is null.
 * If a subset is missing, engagementTotal sums only available non-null fields AND records every missing field.
 */
export function computeEngagement(
  snapshot: Pick<
    MetricSnapshotInput,
    "impressions" | "likes" | "replies" | "reposts" | "quotes" | "bookmarks"
  >
): ComputedEngagement {
  const missingFields: string[] = [];
  if (snapshot.impressions === null) missingFields.push("impressions");
  if (snapshot.likes === null) missingFields.push("likes");
  if (snapshot.replies === null) missingFields.push("replies");
  if (snapshot.reposts === null) missingFields.push("reposts");
  if (snapshot.quotes === null) missingFields.push("quotes");
  if (snapshot.bookmarks === null) missingFields.push("bookmarks");

  const coreValues = [
    snapshot.likes,
    snapshot.replies,
    snapshot.reposts,
    snapshot.quotes,
  ].filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);

  if (coreValues.length === 0) {
    return {
      engagementTotal: null,
      missingFields,
      definitionVersion: ENGAGEMENT_DEFINITION_VERSION,
    };
  }

  const total = coreValues.reduce((sum, val) => sum + val, 0);
  return {
    engagementTotal: total,
    missingFields,
    definitionVersion: ENGAGEMENT_DEFINITION_VERSION,
  };
}

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    const left = sorted[mid - 1];
    const right = sorted[mid];
    if (left === undefined || right === undefined) return null;
    return (left + right) / 2;
  }
  return sorted[mid] ?? null;
}

export function getAgeBucketHours(publishedAtIso: string, observedAtIso: string): number {
  const diffHours =
    (new Date(observedAtIso).getTime() - new Date(publishedAtIso).getTime()) / 3_600_000;
  if (!Number.isFinite(diffHours) || diffHours <= 24) return 24;
  if (diffHours <= 168) return 168;
  if (diffHours <= 720) return 720;
  return 2160;
}

export interface OutlierResult {
  outlierScore: number | null;
  metricBasis: "views" | "engagement" | "unavailable";
  comparisonMode: "age_matched" | "provisional_lifetime" | "insufficient_data";
  sampleSize: number;
  confidence: "high" | "medium" | "low" | "insufficient";
  baselineMedian: number | null;
}

function confidenceFromSampleSize(sampleSize: number): "high" | "medium" | "low" | "insufficient" {
  if (sampleSize >= 30) return "high";
  if (sampleSize >= 15) return "medium";
  if (sampleSize >= MIN_OUTLIER_SAMPLES) return "low";
  return "insufficient";
}

/**
 * Outlier = observed performance / median of comparable same-author posts (same format, comparable age).
 * - Always excludes target post.
 * - Requires at least 10 eligible samples.
 * - Prefers views where consistently available; otherwise falls back to engagement.
 * - If age-matched historical snapshots are unavailable, falls back to clearly labeled provisional_lifetime comparison.
 * - Zero denominator => unavailable (null), never Infinity/NaN.
 */
export function computeOutlierScore(params: {
  targetPostId: string;
  targetFormat: ContentFormat;
  targetViews: number | null;
  targetEngagement: number | null;
  sameAuthorPosts: ComparablePostSample[];
}): OutlierResult {
  const comparable = params.sameAuthorPosts.filter(
    (p) => p.postId !== params.targetPostId && p.contentFormat === params.targetFormat
  );

  // 1) Try age-matched views
  if (params.targetViews !== null) {
    const ageViews = comparable
      .map((p) => p.ageMatchedImpressions)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);
    if (ageViews.length >= MIN_OUTLIER_SAMPLES) {
      const median = computeMedian(ageViews);
      if (median !== null && median > 0) {
        return {
          outlierScore: Number((params.targetViews / median).toFixed(4)),
          metricBasis: "views",
          comparisonMode: "age_matched",
          sampleSize: ageViews.length,
          confidence: confidenceFromSampleSize(ageViews.length),
          baselineMedian: median,
        };
      }
      return {
        outlierScore: null,
        metricBasis: "unavailable",
        comparisonMode: "age_matched",
        sampleSize: ageViews.length,
        confidence: "insufficient",
        baselineMedian: median,
      };
    }
  }

  // 2) Try age-matched engagement
  if (params.targetEngagement !== null) {
    const ageEng = comparable
      .map((p) => p.ageMatchedEngagement)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);
    if (ageEng.length >= MIN_OUTLIER_SAMPLES) {
      const median = computeMedian(ageEng);
      if (median !== null && median > 0) {
        return {
          outlierScore: Number((params.targetEngagement / median).toFixed(4)),
          metricBasis: "engagement",
          comparisonMode: "age_matched",
          sampleSize: ageEng.length,
          confidence: confidenceFromSampleSize(ageEng.length),
          baselineMedian: median,
        };
      }
      return {
        outlierScore: null,
        metricBasis: "unavailable",
        comparisonMode: "age_matched",
        sampleSize: ageEng.length,
        confidence: "insufficient",
        baselineMedian: median,
      };
    }
  }

  // 3) Provisional lifetime fallback — views first
  if (params.targetViews !== null) {
    const lifeViews = comparable
      .map((p) => p.lifetimeImpressions)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);
    if (lifeViews.length >= MIN_OUTLIER_SAMPLES) {
      const median = computeMedian(lifeViews);
      if (median !== null && median > 0) {
        return {
          outlierScore: Number((params.targetViews / median).toFixed(4)),
          metricBasis: "views",
          comparisonMode: "provisional_lifetime",
          sampleSize: lifeViews.length,
          confidence: confidenceFromSampleSize(lifeViews.length),
          baselineMedian: median,
        };
      }
      return {
        outlierScore: null,
        metricBasis: "unavailable",
        comparisonMode: "provisional_lifetime",
        sampleSize: lifeViews.length,
        confidence: "insufficient",
        baselineMedian: median,
      };
    }
  }

  // 4) Provisional lifetime fallback — engagement
  if (params.targetEngagement !== null) {
    const lifeEng = comparable
      .map((p) => p.lifetimeEngagement)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);
    if (lifeEng.length >= MIN_OUTLIER_SAMPLES) {
      const median = computeMedian(lifeEng);
      if (median !== null && median > 0) {
        return {
          outlierScore: Number((params.targetEngagement / median).toFixed(4)),
          metricBasis: "engagement",
          comparisonMode: "provisional_lifetime",
          sampleSize: lifeEng.length,
          confidence: confidenceFromSampleSize(lifeEng.length),
          baselineMedian: median,
        };
      }
      return {
        outlierScore: null,
        metricBasis: "unavailable",
        comparisonMode: "provisional_lifetime",
        sampleSize: lifeEng.length,
        confidence: "insufficient",
        baselineMedian: median,
      };
    }
  }

  return {
    outlierScore: null,
    metricBasis: "unavailable",
    comparisonMode: "insufficient_data",
    sampleSize: comparable.length,
    confidence: "insufficient",
    baselineMedian: null,
  };
}

export interface KinematicsResult {
  velocityPerHour: number | null;
  velocityMetricBasis: "views" | "engagement" | null;
  velocityCorrectionFlagged: boolean;
  accelerationPerHourSq: number | null;
  accelerationCorrectionFlagged: boolean;
}

/**
 * Velocity = delta comparable metric / elapsed hours across last 2 chronological snapshots.
 * Acceleration = (velocity_2 - velocity_1) / elapsed midpoint hours across last 3 chronological snapshots.
 * Negative metric deltas (corrections/unlikes/API adjustments) are FLAGGED and preserved, NEVER silently clamped.
 */
export function computeVelocityAndAcceleration(
  snapshots: MetricSnapshotInput[]
): KinematicsResult {
  if (snapshots.length < 2) {
    return {
      velocityPerHour: null,
      velocityMetricBasis: null,
      velocityCorrectionFlagged: false,
      accelerationPerHourSq: null,
      accelerationCorrectionFlagged: false,
    };
  }

  const ordered = [...snapshots].sort(
    (a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime()
  );

  const last = ordered[ordered.length - 1]!;
  const prev = ordered[ordered.length - 2]!;

  // Determine comparable metric basis consistently across the window
  const hasViewsPair = last.impressions !== null && prev.impressions !== null;
  const lastEng = computeEngagement(last).engagementTotal;
  const prevEng = computeEngagement(prev).engagementTotal;
  const hasEngPair = lastEng !== null && prevEng !== null;

  let basis: "views" | "engagement" | null = null;
  let valPrev: number | null = null;
  let valLast: number | null = null;

  if (hasViewsPair) {
    basis = "views";
    valPrev = prev.impressions;
    valLast = last.impressions;
  } else if (hasEngPair) {
    basis = "engagement";
    valPrev = prevEng;
    valLast = lastEng;
  }

  if (basis === null || valPrev === null || valLast === null) {
    return {
      velocityPerHour: null,
      velocityMetricBasis: null,
      velocityCorrectionFlagged: false,
      accelerationPerHourSq: null,
      accelerationCorrectionFlagged: false,
    };
  }

  const t1 = new Date(prev.observedAt).getTime();
  const t2 = new Date(last.observedAt).getTime();
  const dt2Hours = (t2 - t1) / 3_600_000;
  if (!Number.isFinite(dt2Hours) || dt2Hours <= 0) {
    return {
      velocityPerHour: null,
      velocityMetricBasis: basis,
      velocityCorrectionFlagged: false,
      accelerationPerHourSq: null,
      accelerationCorrectionFlagged: false,
    };
  }

  const delta2 = valLast - valPrev;
  const velocity2 = delta2 / dt2Hours;
  const velocityCorrectionFlagged = delta2 < 0;

  let accelerationPerHourSq: number | null = null;
  let accelerationCorrectionFlagged = false;

  if (ordered.length >= 3) {
    const prev2 = ordered[ordered.length - 3]!;
    const valPrev2 =
      basis === "views"
        ? prev2.impressions
        : computeEngagement(prev2).engagementTotal;
    const t0 = new Date(prev2.observedAt).getTime();
    const dt1Hours = (t1 - t0) / 3_600_000;

    if (valPrev2 !== null && Number.isFinite(dt1Hours) && dt1Hours > 0) {
      const delta1 = valPrev - valPrev2;
      const velocity1 = delta1 / dt1Hours;
      const mid1 = (t0 + t1) / 2;
      const mid2 = (t1 + t2) / 2;
      const dtMidHours = (mid2 - mid1) / 3_600_000;
      if (Number.isFinite(dtMidHours) && dtMidHours > 0) {
        accelerationPerHourSq = Number(((velocity2 - velocity1) / dtMidHours).toFixed(4));
        accelerationCorrectionFlagged = delta1 < 0 || delta2 < 0;
      }
    }
  }

  return {
    velocityPerHour: Number(velocity2.toFixed(4)),
    velocityMetricBasis: basis,
    velocityCorrectionFlagged,
    accelerationPerHourSq,
    accelerationCorrectionFlagged,
  };
}

export function computeEngagementRate(
  engagement: number | null,
  views: number | null
): number | null {
  if (engagement === null || views === null || views <= 0) return null;
  return Number((engagement / views).toFixed(6));
}

export function computeFollowerEfficiency(
  engagement: number | null,
  followers: number | null
): number | null {
  if (engagement === null || followers === null || followers <= 0) return null;
  return Number((engagement / followers).toFixed(6));
}

export interface FullPostScore {
  formulaVersion: string;
  engagementTotal: number | null;
  engagementRate: number | null;
  followerEfficiency: number | null;
  outlier: OutlierResult;
  kinematics: KinematicsResult;
  snapshotCount: number;
  missingFields: string[];
}

export function computeFullPostScore(params: {
  postId: string;
  contentFormat: ContentFormat;
  authorFollowers: number | null;
  snapshots: MetricSnapshotInput[];
  sameAuthorPosts: ComparablePostSample[];
}): FullPostScore {
  const ordered = [...params.snapshots].sort(
    (a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime()
  );
  const latest = ordered[ordered.length - 1];
  if (!latest) {
    return {
      formulaVersion: FORMULA_VERSION,
      engagementTotal: null,
      engagementRate: null,
      followerEfficiency: null,
      outlier: {
        outlierScore: null,
        metricBasis: "unavailable",
        comparisonMode: "insufficient_data",
        sampleSize: 0,
        confidence: "insufficient",
        baselineMedian: null,
      },
      kinematics: {
        velocityPerHour: null,
        velocityMetricBasis: null,
        velocityCorrectionFlagged: false,
        accelerationPerHourSq: null,
        accelerationCorrectionFlagged: false,
      },
      snapshotCount: 0,
      missingFields: ["impressions", "likes", "replies", "reposts", "quotes", "bookmarks"],
    };
  }

  const engagement = computeEngagement(latest);
  const engagementRate = computeEngagementRate(
    engagement.engagementTotal,
    latest.impressions
  );
  const followerEfficiency = computeFollowerEfficiency(
    engagement.engagementTotal,
    params.authorFollowers
  );
  const outlier = computeOutlierScore({
    targetPostId: params.postId,
    targetFormat: params.contentFormat,
    targetViews: latest.impressions,
    targetEngagement: engagement.engagementTotal,
    sameAuthorPosts: params.sameAuthorPosts,
  });
  const kinematics = computeVelocityAndAcceleration(ordered);

  return {
    formulaVersion: FORMULA_VERSION,
    engagementTotal: engagement.engagementTotal,
    engagementRate,
    followerEfficiency,
    outlier,
    kinematics,
    snapshotCount: ordered.length,
    missingFields: engagement.missingFields,
  };
}

export interface CreatorGrowthSummary {
  status: "available" | "insufficient_data";
  snapshotCount: number;
  startFollowers: number | null;
  endFollowers: number | null;
  absoluteDelta: number | null;
  percentChange: number | null;
  followersPerDay: number | null;
  elapsedDays: number | null;
  correctionFlagged: boolean;
}

export function computeCreatorGrowth(
  snapshots: Array<{ observedAt: string; followersCount: number | null }>
): CreatorGrowthSummary {
  const valid = snapshots
    .filter((s) => s.followersCount !== null && Number.isFinite(s.followersCount))
    .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());

  if (valid.length < 2) {
    return {
      status: "insufficient_data",
      snapshotCount: valid.length,
      startFollowers: valid[0]?.followersCount ?? null,
      endFollowers: valid[valid.length - 1]?.followersCount ?? null,
      absoluteDelta: null,
      percentChange: null,
      followersPerDay: null,
      elapsedDays: null,
      correctionFlagged: false,
    };
  }

  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const elapsedDays =
    (new Date(last.observedAt).getTime() - new Date(first.observedAt).getTime()) /
    86_400_000;

  if (!Number.isFinite(elapsedDays) || elapsedDays <= 0) {
    return {
      status: "insufficient_data",
      snapshotCount: valid.length,
      startFollowers: first.followersCount,
      endFollowers: last.followersCount,
      absoluteDelta: null,
      percentChange: null,
      followersPerDay: null,
      elapsedDays: null,
      correctionFlagged: false,
    };
  }

  const delta = last.followersCount! - first.followersCount!;
  const pct =
    first.followersCount! > 0 ? Number((delta / first.followersCount!).toFixed(6)) : null;

  return {
    status: "available",
    snapshotCount: valid.length,
    startFollowers: first.followersCount,
    endFollowers: last.followersCount,
    absoluteDelta: delta,
    percentChange: pct,
    followersPerDay: Number((delta / elapsedDays).toFixed(2)),
    elapsedDays: Number(elapsedDays.toFixed(2)),
    correctionFlagged: delta < 0,
  };
}

export interface TopicTrendWindowInput {
  windowHours: number;
  currentPosts: number;
  previousPosts: number;
  currentCreators: number;
  previousCreators: number;
  currentEngagement: number;
  previousEngagement: number;
}

export interface TopicTrendEvaluation {
  windowHours: number;
  postGrowthRatio: number | null;
  creatorGrowthRatio: number | null;
  engagementGrowthRatio: number | null;
  compositeTrendScore: number | null;
  coverageCaveat: string;
}

export function computeTopicTrend(input: TopicTrendWindowInput): TopicTrendEvaluation {
  const postGrowthRatio =
    input.previousPosts > 0
      ? Number((input.currentPosts / input.previousPosts).toFixed(4))
      : null;
  const creatorGrowthRatio =
    input.previousCreators > 0
      ? Number((input.currentCreators / input.previousCreators).toFixed(4))
      : null;
  const engagementGrowthRatio =
    input.previousEngagement > 0
      ? Number((input.currentEngagement / input.previousEngagement).toFixed(4))
      : null;

  const components = [postGrowthRatio, creatorGrowthRatio, engagementGrowthRatio].filter(
    (v): v is number => v !== null
  );
  const compositeTrendScore =
    components.length > 0 && input.currentCreators >= 3
      ? Number((components.reduce((a, b) => a + b, 0) / components.length).toFixed(4))
      : null;

  const coverageCaveat =
    input.currentPosts === 0
      ? "No English posts indexed in this window yet. Metrics reflect Legiit Intelligence's sampled index, not all of X."
      : input.currentCreators < 3
        ? `Low independent creator breadth (${input.currentCreators} creators in last ${input.windowHours}h). Trend score held as provisional/unavailable; sampled index only.`
        : `Computed across ${input.currentPosts} unique posts from ${input.currentCreators} independent creators in the last ${input.windowHours}h vs prior ${input.windowHours}h. Sampled English index only—not all of X.`;

  return {
    windowHours: input.windowHours,
    postGrowthRatio,
    creatorGrowthRatio,
    engagementGrowthRatio,
    compositeTrendScore,
    coverageCaveat,
  };
}

export interface UsernameGradeReport {
  status: "graded" | "insufficient_data";
  overallGrade: "A+" | "A" | "B+" | "B" | "C+" | "C" | "D" | null;
  numericScore: number | null;
  samplePostCount: number;
  medianEngagement: number | null;
  medianViews: number | null;
  outlierHitRate: number | null;
  avgEngagementRate: number | null;
  followerEfficiency: number | null;
  formatDiversityCount: number;
  notes: string[];
}

export function computeUsernameGrade(params: {
  followersCount: number | null;
  posts: Array<{
    contentFormat: ContentFormat;
    impressions: number | null;
    engagement: number | null;
    outlierScore: number | null;
  }>;
}): UsernameGradeReport {
  if (params.posts.length < 3) {
    return {
      status: "insufficient_data",
      overallGrade: null,
      numericScore: null,
      samplePostCount: params.posts.length,
      medianEngagement: null,
      medianViews: null,
      outlierHitRate: null,
      avgEngagementRate: null,
      followerEfficiency: null,
      formatDiversityCount: new Set(params.posts.map((p) => p.contentFormat)).size,
      notes: [
        "At least 3 indexed English posts are required to compute a factual creator grade. Scores are never fabricated.",
      ],
    };
  }

  const engagements = params.posts
    .map((p) => p.engagement)
    .filter((v): v is number => v !== null);
  const views = params.posts
    .map((p) => p.impressions)
    .filter((v): v is number => v !== null && v > 0);
  const outliers = params.posts
    .map((p) => p.outlierScore)
    .filter((v): v is number => v !== null);

  const medianEngagement = computeMedian(engagements);
  const medianViews = computeMedian(views);
  const outlierHitRate =
    outliers.length > 0
      ? Number((outliers.filter((v) => v >= 2.0).length / outliers.length).toFixed(4))
      : null;

  const rates = params.posts
    .map((p) => computeEngagementRate(p.engagement, p.impressions))
    .filter((v): v is number => v !== null);
  const avgEngagementRate =
    rates.length > 0
      ? Number((rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(6))
      : null;

  const followerEfficiency = computeFollowerEfficiency(
    medianEngagement,
    params.followersCount
  );
  const formatDiversityCount = new Set(params.posts.map((p) => p.contentFormat)).size;

  // Deterministic transparent 0-100 rubric derived strictly from available real signals
  let points = 40;
  if (avgEngagementRate !== null) {
    points += Math.min(25, Math.round(avgEngagementRate * 600));
  }
  if (followerEfficiency !== null) {
    points += Math.min(20, Math.round(followerEfficiency * 400));
  }
  if (outlierHitRate !== null) {
    points += Math.min(10, Math.round(outlierHitRate * 25));
  }
  points += Math.min(5, formatDiversityCount * 2);
  const numericScore = Math.max(0, Math.min(100, points));

  const overallGrade: UsernameGradeReport["overallGrade"] =
    numericScore >= 92
      ? "A+"
      : numericScore >= 85
        ? "A"
        : numericScore >= 78
          ? "B+"
          : numericScore >= 70
            ? "B"
            : numericScore >= 62
              ? "C+"
              : numericScore >= 52
                ? "C"
                : "D";

  const notes: string[] = [
    `Based strictly on ${params.posts.length} indexed English posts (sampled coverage, not all of X).`,
  ];
  if (outliers.length === 0) {
    notes.push("Outlier hit rate unavailable until at least 10 comparable posts per format are indexed.");
  }
  if (views.length === 0) {
    notes.push("View/impression counts unavailable in snapshots; engagement rate omitted rather than zero-filled.");
  }

  return {
    status: "graded",
    overallGrade,
    numericScore,
    samplePostCount: params.posts.length,
    medianEngagement,
    medianViews,
    outlierHitRate,
    avgEngagementRate,
    followerEfficiency,
    formatDiversityCount,
    notes,
  };
}
