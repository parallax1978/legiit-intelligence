import { describe, expect, it } from "vitest";
import {
  computeCreatorGrowth,
  computeEngagement,
  computeEngagementRate,
  computeFollowerEfficiency,
  computeFullPostScore,
  computeOutlierScore,
  computeTopicTrend,
  computeUsernameGrade,
  computeVelocityAndAcceleration,
  type ComparablePostSample,
} from "@/lib/scoring/engine";

describe("Deterministic Scoring Engine (v1.0.0)", () => {
  it("preserves missing NULL metrics separately from 0 and computes non-overlapping engagement", () => {
    const allNull = computeEngagement({
      impressions: null,
      likes: null,
      replies: null,
      reposts: null,
      quotes: null,
      bookmarks: null,
    });
    expect(allNull.engagementTotal).toBeNull();
    expect(allNull.missingFields).toEqual([
      "impressions",
      "likes",
      "replies",
      "reposts",
      "quotes",
      "bookmarks",
    ]);

    const partial = computeEngagement({
      impressions: null,
      likes: 40,
      replies: 5,
      reposts: 10,
      quotes: 2,
      bookmarks: null,
    });
    expect(partial.engagementTotal).toBe(57);
    expect(partial.missingFields).toEqual(["impressions", "bookmarks"]);
  });

  it("computes outlier excluding target post, requiring >= 10 same-format samples, preferring views over engagement", () => {
    const peers: ComparablePostSample[] = Array.from({ length: 12 }, (_, idx) => ({
      postId: `peer-${idx}`,
      publishedAt: "2026-12-01T00:00:00Z",
      contentFormat: "text",
      ageMatchedImpressions: 1000,
      ageMatchedEngagement: 50,
      lifetimeImpressions: 2000,
      lifetimeEngagement: 80,
    }));

    // Include target inside array to prove it is excluded
    peers.push({
      postId: "target-1",
      publishedAt: "2026-12-01T00:00:00Z",
      contentFormat: "text",
      ageMatchedImpressions: 999_999,
      ageMatchedEngagement: 99_999,
      lifetimeImpressions: 999_999,
      lifetimeEngagement: 99_999,
    });

    const res = computeOutlierScore({
      targetPostId: "target-1",
      targetFormat: "text",
      targetViews: 4000,
      targetEngagement: 150,
      sameAuthorPosts: peers,
    });

    expect(res.outlierScore).toBe(4);
    expect(res.metricBasis).toBe("views");
    expect(res.comparisonMode).toBe("age_matched");
    expect(res.sampleSize).toBe(12);
    expect(res.confidence).toBe("low");
  });

  it("returns insufficient_data when fewer than 10 comparable samples exist", () => {
    const peers: ComparablePostSample[] = Array.from({ length: 9 }, (_, idx) => ({
      postId: `peer-${idx}`,
      publishedAt: "2026-12-01T00:00:00Z",
      contentFormat: "video",
      ageMatchedImpressions: 1000,
      ageMatchedEngagement: 40,
      lifetimeImpressions: 1000,
      lifetimeEngagement: 40,
    }));

    const res = computeOutlierScore({
      targetPostId: "target-v",
      targetFormat: "video",
      targetViews: 5000,
      targetEngagement: 200,
      sameAuthorPosts: peers,
    });

    expect(res.outlierScore).toBeNull();
    expect(res.comparisonMode).toBe("insufficient_data");
    expect(res.metricBasis).toBe("unavailable");
  });

  it("falls back to clearly labeled provisional_lifetime when age-matched snapshots are unavailable", () => {
    const peers: ComparablePostSample[] = Array.from({ length: 15 }, (_, idx) => ({
      postId: `peer-${idx}`,
      publishedAt: "2026-12-01T00:00:00Z",
      contentFormat: "image",
      ageMatchedImpressions: null,
      ageMatchedEngagement: null,
      lifetimeImpressions: null,
      lifetimeEngagement: 100,
    }));

    const res = computeOutlierScore({
      targetPostId: "target-img",
      targetFormat: "image",
      targetViews: null,
      targetEngagement: 350,
      sameAuthorPosts: peers,
    });

    expect(res.outlierScore).toBe(3.5);
    expect(res.metricBasis).toBe("engagement");
    expect(res.comparisonMode).toBe("provisional_lifetime");
    expect(res.confidence).toBe("medium");
  });

  it("returns unavailable (null) when baseline median denominator is zero", () => {
    const peers: ComparablePostSample[] = Array.from({ length: 11 }, (_, idx) => ({
      postId: `peer-${idx}`,
      publishedAt: "2026-12-01T00:00:00Z",
      contentFormat: "text",
      ageMatchedImpressions: 0,
      ageMatchedEngagement: 0,
      lifetimeImpressions: 0,
      lifetimeEngagement: 0,
    }));

    const res = computeOutlierScore({
      targetPostId: "t-zero",
      targetFormat: "text",
      targetViews: 500,
      targetEngagement: 20,
      sameAuthorPosts: peers,
    });

    expect(res.outlierScore).toBeNull();
    expect(res.metricBasis).toBe("unavailable");
  });

  it("computes velocity and acceleration across snapshots and flags negative corrections without clamping", () => {
    const growing = computeVelocityAndAcceleration([
      {
        observedAt: "2026-12-01T00:00:00Z",
        impressions: 1000,
        likes: 20,
        replies: 2,
        reposts: 3,
        quotes: 1,
        bookmarks: 4,
      },
      {
        observedAt: "2026-12-01T02:00:00Z",
        impressions: 1400,
        likes: 30,
        replies: 4,
        reposts: 5,
        quotes: 1,
        bookmarks: 6,
      },
      {
        observedAt: "2026-12-01T04:00:00Z",
        impressions: 2200,
        likes: 50,
        replies: 6,
        reposts: 9,
        quotes: 2,
        bookmarks: 10,
      },
    ]);
    // v1 = 400/2 = 200/hr, v2 = 800/2 = 400/hr, midpoint dt = 2h -> accel = (400-200)/2 = 100/hr^2
    expect(growing.velocityPerHour).toBe(400);
    expect(growing.velocityMetricBasis).toBe("views");
    expect(growing.velocityCorrectionFlagged).toBe(false);
    expect(growing.accelerationPerHourSq).toBe(100);
    expect(growing.accelerationCorrectionFlagged).toBe(false);

    const corrected = computeVelocityAndAcceleration([
      {
        observedAt: "2026-12-01T00:00:00Z",
        impressions: 500,
        likes: 10,
        replies: 0,
        reposts: 0,
        quotes: 0,
        bookmarks: null,
      },
      {
        observedAt: "2026-12-01T01:00:00Z",
        impressions: 480,
        likes: 9,
        replies: 0,
        reposts: 0,
        quotes: 0,
        bookmarks: null,
      },
    ]);
    expect(corrected.velocityPerHour).toBe(-20);
    expect(corrected.velocityCorrectionFlagged).toBe(true);
  });

  it("guards engagement rate, follower efficiency, topic trends, creator growth, and username grader edge cases", () => {
    expect(computeEngagementRate(50, 0)).toBeNull();
    expect(computeEngagementRate(50, 1000)).toBe(0.05);
    expect(computeFollowerEfficiency(50, 0)).toBeNull();
    expect(computeFollowerEfficiency(50, 2500)).toBe(0.02);

    const trend = computeTopicTrend({
      windowHours: 24,
      currentPosts: 30,
      previousPosts: 15,
      currentCreators: 12,
      previousCreators: 6,
      currentEngagement: 3000,
      previousEngagement: 1500,
    });
    expect(trend.compositeTrendScore).toBe(2);
    expect(trend.coverageCaveat).toContain("Sampled English index only");

    const growthSingle = computeCreatorGrowth([
      { observedAt: "2026-12-01T00:00:00Z", followersCount: 1000 },
    ]);
    expect(growthSingle.status).toBe("insufficient_data");

    const growthMulti = computeCreatorGrowth([
      { observedAt: "2026-12-01T00:00:00Z", followersCount: 1000 },
      { observedAt: "2026-12-11T00:00:00Z", followersCount: 1250 },
    ]);
    expect(growthMulti.status).toBe("available");
    expect(growthMulti.absoluteDelta).toBe(250);
    expect(growthMulti.followersPerDay).toBe(25);

    const gradeThin = computeUsernameGrade({ followersCount: 1000, posts: [] });
    expect(gradeThin.status).toBe("insufficient_data");
    expect(gradeThin.overallGrade).toBeNull();

    const full = computeFullPostScore({
      postId: "p1",
      contentFormat: "text",
      authorFollowers: 1000,
      snapshots: [],
      sameAuthorPosts: [],
    });
    expect(full.engagementTotal).toBeNull();
    expect(full.outlier.comparisonMode).toBe("insufficient_data");
  });
});
