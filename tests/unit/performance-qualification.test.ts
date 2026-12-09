import { beforeEach, describe, expect, it, vi } from "vitest";
import { qualifyExceptionalPerformance } from "@/lib/intelligence/performance";
import {
  isPerformanceQualification,
  isQualifiedPerformanceSource,
} from "@/lib/intelligence/performance-proof";
import type { RelevanceEvaluatedPost } from "@/lib/intelligence/types";

const { from, getUserTimeline, lookupProfileByUsername, batchLookupPosts } = vi.hoisted(() => ({
  from: vi.fn(), getUserTimeline: vi.fn(), lookupProfileByUsername: vi.fn(), batchLookupPosts: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: () => ({ from }) }));
vi.mock("@/lib/ingestion/pipeline", () => ({ assertCollectionAllowed: async () => undefined }));
vi.mock("@/lib/providers/registry", () => ({
  getSocialDataProvider: () => ({ getUserTimeline, lookupProfileByUsername, batchLookupPosts }),
}));

const now = Date.parse("2026-12-09T12:00:00Z");
const hour = 3_600_000;
const ago = (hours: number) => new Date(now - hours * hour).toISOString();

function target(overrides: Partial<RelevanceEvaluatedPost> = {}): RelevanceEvaluatedPost {
  const id = "2000000000000000000";
  const url = `https://x.com/example/status/${id}`;
  return {
    externalId: id,
    authorUsername: "example",
    authorDisplayName: null,
    authorBio: null,
    authorFollowersCount: 1_000,
    text: "A relevant post with an observed result.",
    publishedAt: ago(3),
    canonicalUrl: url,
    citationUrl: url,
    metricsObservedAt: ago(0),
    contentFormat: "text",
    postType: "original",
    impressions: 12_000,
    likes: 550,
    replies: null,
    reposts: null,
    quotes: null,
    bookmarks: null,
    engagementTotal: null,
    outlierScore: null,
    origin: "live_x_search",
    queryOrigin: "example topic",
    relevanceLevel: "central",
    relevanceScore: 85,
    satisfiesObjective: true,
    relevanceReason: "Directly relevant.",
    ...overrides,
  };
}

function indexedPost(index: number, views: number, overrides: Record<string, unknown> = {}) {
  const id = `20000000000000000${index.toString().padStart(2, "0")}`;
  const url = `https://x.com/example/status/${id}`;
  return {
    external_id: id,
    canonical_url: url,
    provenance: { citationUrl: url },
    published_at: ago(25 + index),
    latest_metrics_observed_at: ago(20 + index),
    content_format: "text",
    post_type: "original",
    latest_impressions: views,
    latest_likes: null,
    latest_reposts: null,
    ...overrides,
  };
}

function indexedHistory(posts: ReturnType<typeof indexedPost>[] = [], author = "example") {
  const chain = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [{ username_lower: author, posts }], error: null }),
  };
  from.mockImplementation((table: string) => table === "profiles" ? chain : {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: [], error: null }),
  });
}

describe("Exceptional performance qualification", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    indexedHistory();
  });

  it("rejects 78 and 11 views, unavailable metrics, and contradictory counts without calling Grok", async () => {
    const sources = [
      target({ impressions: 78, likes: null }),
      target({ impressions: 11, likes: null }),
      target({ impressions: null, likes: null }),
      target({ impressions: 78, likes: 550 }),
      target({ impressions: 500, likes: 500 }),
      target({ metricsObservedAt: undefined }),
    ];
    const result = await qualifyExceptionalPerformance(sources, { now });
    expect(result).toMatchObject({
      qualified: [], unqualifiedCount: sources.length, usage: [],
      diagnostics: { metricFloor: sources.length },
    });
    expect(getUserTimeline).not.toHaveBeenCalled();
  });

  it("requires absolute outperformance against a known small audience", async () => {
    const result = await qualifyExceptionalPerformance([
      target(),
      target({ authorFollowersCount: 15_000 }),
      target({ authorFollowersCount: 500_000, impressions: 100_000_000 }),
      target({ authorFollowersCount: null, impressions: 100_000_000 }),
    ], { now, maxAuthorLookups: 0 });
    expect(result.qualified).toHaveLength(1);
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      method: "absolute_threshold", metric: "views", value: 12_000, followers: 1_000,
    });
    expect(isQualifiedPerformanceSource(result.qualified[0]!)).toBe(true);
  });

  it("qualifies a small response against a genuine same-metric creator median and ignores weak comparators", async () => {
    indexedHistory([
      indexedPost(1, 100), indexedPost(2, 250), indexedPost(3, 400),
      indexedPost(4, 100_000, { content_format: "video" }),
      indexedPost(5, 100_000, { latest_metrics_observed_at: ago(29) }),
    ]);
    const result = await qualifyExceptionalPerformance([
      target({ impressions: 1_000, likes: null, authorFollowersCount: 300_000 }),
    ], { now, maxAuthorLookups: 0 });
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      method: "creator_baseline", metric: "views", value: 1_000,
      comparator: { median: 250, multiple: 4, sampleSize: 3, minAgeHours: 5, maxAgeHours: 5 },
    });
    expect(isQualifiedPerformanceSource(result.qualified[0]!)).toBe(true);
    const qualification = result.qualified[0]?.performanceQualification;
    expect(isPerformanceQualification({ ...qualification, value: 999 })).toBe(false);
  });

  it("does not use the absolute threshold to override a routine creator baseline", async () => {
    indexedHistory([indexedPost(1, 8_000), indexedPost(2, 10_000), indexedPost(3, 11_000)]);
    const result = await qualifyExceptionalPerformance([target()], { now });
    expect(result.qualified).toEqual([]);
    expect(getUserTimeline).not.toHaveBeenCalled();
  });

  it("rechecks absolute results when budget permits and vetoes a routine live median", async () => {
    const source = target();
    const indexOnly = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 0 });
    expect(indexOnly.qualified[0]?.performanceQualification.method).toBe("absolute_threshold");
    const timelineForViews = (values: number[]) => ({
      posts: values.map((views, index) => {
        const post = indexedPost(index + 1, views);
        return {
          externalId: post.external_id,
          authorUsername: "example",
          canonicalUrl: post.canonical_url,
          provenance: { citationUrl: post.canonical_url },
          publishedAt: post.published_at,
          contentFormat: "text",
          postType: "original",
          metrics: { observedAt: post.latest_metrics_observed_at, impressions: views },
        };
      }),
      usage: { requestCount: 1, estimatedCostUsd: 0.01 },
    });
    getUserTimeline.mockResolvedValueOnce(timelineForViews([9_000, 11_000]));
    const thinHistory = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 1 });
    expect(thinHistory.qualified[0]?.performanceQualification.method).toBe("absolute_threshold");
    expect(thinHistory.vetoedPostIds).toEqual([]);

    getUserTimeline.mockResolvedValueOnce(timelineForViews([9_000, 10_000, 11_000]));
    const routine = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 1 });
    expect(routine.qualified).toEqual([]);
    expect(routine.vetoedPostIds).toEqual([source.externalId]);

    getUserTimeline.mockResolvedValueOnce(timelineForViews([1_000, 2_000, 3_000]));
    const outlier = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 1 });
    expect(outlier.qualified[0]?.performanceQualification).toMatchObject({
      method: "creator_baseline",
      comparator: { median: 2_000, multiple: 6 },
    });
  });

  it("uses strong observed likes when views are unknown and enforces the smaller-creator audience", async () => {
    const result = await qualifyExceptionalPerformance([
      target({ impressions: null, likes: 700 }),
      target({ impressions: null, likes: 10_000, authorFollowersCount: 26_000 }),
      target({ impressions: null, likes: 10_000, authorFollowersCount: null }),
    ], { now, audience: "smaller", maxAuthorLookups: 0 });
    expect(result.qualified).toHaveLength(1);
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      method: "absolute_threshold", metric: "likes", value: 700,
    });
  });

  it("uses handle-scoped Grok only for a neutral citation needing author corroboration", async () => {
    const url = "https://x.com/i/status/2000000000000000000";
    const source = target({ canonicalUrl: url, citationUrl: url, authorFollowersCount: null });
    const baseline = () => qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 1, timeoutMs: 2_500 });
    getUserTimeline.mockResolvedValue({
      profile: { username: "example", followersCount: 1_000 },
      posts: [],
      usage: { estimatedCostUsd: 0.01 },
    });
    expect((await baseline()).qualified).toEqual([]);
    getUserTimeline.mockResolvedValue({
      profile: { username: "example", followersCount: 1_000 },
      posts: [{
        externalId: source.externalId, authorUsername: "another_handle",
        canonicalUrl: url, provenance: { citationUrl: url },
      }],
      usage: { estimatedCostUsd: 0.01 },
    });
    expect((await baseline()).qualified).toEqual([]);
    getUserTimeline.mockResolvedValue({
      profile: { username: "example", followersCount: 1_000 },
      posts: [{
        externalId: source.externalId, authorUsername: "example",
        canonicalUrl: url, provenance: { citationUrl: url }, publishedAt: source.publishedAt,
        contentFormat: "text", postType: "original",
        metrics: { observedAt: source.metricsObservedAt, impressions: source.impressions, likes: source.likes },
      }],
      usage: { estimatedCostUsd: 0.01 },
    });
    const result = await baseline();
    expect(getUserTimeline).toHaveBeenCalledWith("handle:example", expect.objectContaining({
      timeoutMs: 2_500, anchorPostIds: [source.externalId],
    }));
    expect(result.qualified[0]?.canonicalUrl).toBe(url);
    expect(result.qualified[0]?.performanceQualification.authorVerification).toBe("handle_scoped_timeline");
    expect(isQualifiedPerformanceSource(result.qualified[0]!)).toBe(true);
  });

  it("reuses one creator request slot for a high-response named post whose audience is unknown", async () => {
    lookupProfileByUsername.mockResolvedValue({
      usage: { requestCount: 1, estimatedCostUsd: 0.01 },
      profile: {
        username: "example", followersCount: 1_000, observedAt: ago(0),
        isProtected: false, provenance: { provider: "xai_grok" },
      },
    });
    const result = await qualifyExceptionalPerformance([
      target({ authorFollowersCount: null }),
    ], { now, maxAuthorLookups: 1, timeoutMs: 6_000 });

    expect(lookupProfileByUsername).toHaveBeenCalledWith(
      "example", { requireNativeEvidence: true, timeoutMs: 6_000 }
    );
    expect(getUserTimeline).not.toHaveBeenCalled();
    expect(result.lookupAuthors).toEqual(["example"]);
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      followers: 1_000,
      followerObservation: { method: "native_profile_lookup", observedAt: ago(0) },
    });
  });

  it("corroborates an independently returned neutral citation with exact ID, handle, and text", async () => {
    const url = "https://x.com/i/status/2000000000000000000";
    const source = target({ canonicalUrl: url, citationUrl: url });
    const otherPost = indexedPost(1, 100);
    getUserTimeline.mockResolvedValue({
      profile: { username: "example", followersCount: 1_000 },
      posts: [{
        externalId: otherPost.external_id, authorUsername: "example",
        canonicalUrl: otherPost.canonical_url, provenance: { citationUrl: otherPost.canonical_url },
        publishedAt: otherPost.published_at, contentFormat: "text", postType: "original",
        metrics: { observedAt: otherPost.latest_metrics_observed_at, impressions: 100 },
      }],
      usage: { requestCount: 1, estimatedCostUsd: 0.01 },
    });
    batchLookupPosts.mockResolvedValue({
      posts: [{
        externalId: source.externalId, authorUsername: "example",
        canonicalUrl: url, provenance: { citationUrl: url }, text: source.text,
      }],
      nativePostsFetched: 1,
      usage: { requestCount: 1, estimatedCostUsd: 0.01 },
    });
    const result = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 2 });

    expect(batchLookupPosts).toHaveBeenCalledWith([source.externalId], expect.objectContaining({
      timeoutMs: expect.any(Number),
    }));
    expect(result.usage).toHaveLength(2);
    expect(result.qualified[0]?.canonicalUrl).toBe(url);
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      authorVerification: "exact_id_corroborated", authorCitationUrl: url,
      authorCorroboration: { nativePostsFetched: 1, matchedTextChars: source.text.length },
    });
    expect(isQualifiedPerformanceSource(result.qualified[0]!)).toBe(true);
  });

  it("rejects exact-ID rechecks with missing native telemetry or a mismatching post, handle, or excerpt", async () => {
    const url = "https://x.com/i/status/2000000000000000000";
    const source = target({ canonicalUrl: url, citationUrl: url });
    const post = {
      externalId: source.externalId, authorUsername: "example",
      canonicalUrl: url, provenance: { citationUrl: url }, text: source.text,
    };
    for (const [resultPost, nativePostsFetched] of [
      [post, undefined],
      [post, 0],
      [{ ...post, externalId: "2000000000000000001" }, 1],
      [{ ...post, authorUsername: "examples" }, 1],
      [{ ...post, text: "A tangential, completely different post." }, 1],
    ] as const) {
      batchLookupPosts.mockResolvedValue({
        posts: [resultPost], nativePostsFetched,
        usage: { requestCount: 1, xPostsFetched: 1, estimatedCostUsd: 0.01 },
      });
      const result = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 1 });
      expect(result.qualified).toEqual([]);
      expect(result.diagnostics.authorUnverified).toBe(1);
    }
  });

  it("runs a native audience lookup and direct neutral-post corroboration in the same two-slot pass", async () => {
    const url = "https://x.com/i/status/2000000000000000000";
    const source = target({ canonicalUrl: url, citationUrl: url, authorFollowersCount: null });
    const profile = {
      username: "example", followersCount: 1_000, observedAt: ago(0),
      isProtected: false, provenance: { provider: "xai_grok" },
    };
    lookupProfileByUsername.mockResolvedValue({ profile, usage: { requestCount: 1, estimatedCostUsd: 0.01 } });
    batchLookupPosts.mockResolvedValue({
      posts: [{
        externalId: source.externalId, authorUsername: "example",
        canonicalUrl: url, provenance: { citationUrl: url }, text: source.text,
      }],
      nativePostsFetched: 1,
      usage: { requestCount: 1, estimatedCostUsd: 0.01 },
    });
    const result = await qualifyExceptionalPerformance([source], { now, maxAuthorLookups: 2, timeoutMs: 18_000 });
    expect(lookupProfileByUsername).toHaveBeenCalledWith("example", expect.objectContaining({ timeoutMs: 15_000 }));
    expect(batchLookupPosts).toHaveBeenCalledTimes(1);
    expect(getUserTimeline).not.toHaveBeenCalled();
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      method: "absolute_threshold", followers: 1_000, authorVerification: "exact_id_corroborated",
    });
  });

  it("batches four distinct neutral authors and qualifies a different unknown audience only by history", async () => {
    const sources = ["first", "first", "second", "third", "fourth", "fifth"].map((authorUsername, index) => {
      const externalId = `200000000000000010${index}`;
      const url = `https://x.com/i/status/${externalId}`;
      return target({
        externalId, authorUsername, authorFollowersCount: null,
        canonicalUrl: url, citationUrl: url,
      });
    });
    indexedHistory([1_000, 2_000, 3_000].map((views, index) => {
      const post = indexedPost(index + 1, views);
      const url = `https://x.com/second/status/${post.external_id}`;
      return { ...post, canonical_url: url, provenance: { citationUrl: url } };
    }), "second");
    const matchingSource = sources[2]!;
    lookupProfileByUsername.mockResolvedValue({ profile: null, usage: { requestCount: 1 } });
    batchLookupPosts.mockResolvedValue({
      posts: [{
        externalId: matchingSource.externalId,
        authorUsername: matchingSource.authorUsername,
        canonicalUrl: matchingSource.canonicalUrl,
        provenance: { citationUrl: matchingSource.canonicalUrl },
        text: matchingSource.text,
      }],
      nativePostsFetched: 1,
      usage: { requestCount: 1 },
    });
    const result = await qualifyExceptionalPerformance(sources, { now, maxAuthorLookups: 2 });
    expect(lookupProfileByUsername).toHaveBeenCalledWith("first", expect.anything());
    expect(batchLookupPosts).toHaveBeenCalledWith(
      [sources[0]!.externalId, sources[2]!.externalId, sources[3]!.externalId, sources[4]!.externalId],
      expect.anything()
    );
    expect(result.qualified).toHaveLength(1);
    expect(result.qualified[0]?.performanceQualification).toMatchObject({
      authorUsername: "second", followers: null, method: "creator_baseline",
      comparator: { median: 2_000, multiple: 6 },
    });
    const smaller = await qualifyExceptionalPerformance(sources, { now, maxAuthorLookups: 2, audience: "smaller" });
    expect(smaller.qualified).toEqual([]);
  });

  it("carries exact verification into the next pass without recording a creator lookup for that author", async () => {
    const sources = ["first", "second"].map((authorUsername, index) => {
      const externalId = `200000000000000012${index}`;
      const url = `https://x.com/i/status/${externalId}`;
      return target({ externalId, authorUsername, authorFollowersCount: null, canonicalUrl: url, citationUrl: url });
    });
    const second = sources[1]!;
    lookupProfileByUsername
      .mockResolvedValueOnce({ profile: null, usage: { requestCount: 1 } })
      .mockResolvedValueOnce({
        profile: {
          username: "second", followersCount: 1_000, observedAt: ago(0),
          isProtected: false, provenance: { provider: "xai_grok" },
        },
        usage: { requestCount: 1 },
      });
    batchLookupPosts.mockResolvedValue({
      posts: [{
        externalId: second.externalId, authorUsername: second.authorUsername,
        canonicalUrl: second.canonicalUrl, provenance: { citationUrl: second.canonicalUrl }, text: second.text,
      }],
      nativePostsFetched: 1,
      usage: { requestCount: 1 },
    });
    const firstPass = await qualifyExceptionalPerformance(sources, { now, maxAuthorLookups: 2 });
    expect(firstPass.lookupAuthors).toEqual(["first"]);
    expect(firstPass.attemptedStatusIds).toEqual(sources.map((source) => source.externalId));
    expect(firstPass.qualified).toEqual([]);

    const nextOptions = {
      now, maxAuthorLookups: 1,
      excludeLookupAuthors: new Set(firstPass.lookupAuthors),
      attemptedStatusIds: new Set(firstPass.attemptedStatusIds),
      authorRechecks: new Map(firstPass.authorRechecks.map((proof) => [proof.postId, proof])),
    };
    const secondPass = await qualifyExceptionalPerformance(sources, nextOptions);
    expect(lookupProfileByUsername).toHaveBeenLastCalledWith("second", expect.anything());
    expect(batchLookupPosts).toHaveBeenCalledTimes(1);
    expect(secondPass.qualified[0]?.performanceQualification).toMatchObject({
      authorUsername: "second", followers: 1_000, authorVerification: "exact_id_corroborated",
    });

    const revised = await qualifyExceptionalPerformance(
      [{ ...second, text: "Different source excerpt after initial retrieval.", authorFollowersCount: 1_000 }],
      { ...nextOptions, maxAuthorLookups: 0 },
    );
    expect(revised.qualified).toEqual([]);
  });
});
