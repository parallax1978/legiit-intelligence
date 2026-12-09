import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedPost, NormalizedProfile } from "@/lib/providers/types";
import type { QualifiedPerformanceSource, RelevanceEvaluatedPost } from "@/lib/intelligence/types";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  searchPosts: vi.fn(),
  batchLookupPosts: vi.fn(),
  archiveRows: vi.fn(),
  qualifiedArchive: vi.fn(),
  chat: vi.fn(),
  qualify: vi.fn(),
  ingest: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleClient: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));
vi.mock("@/lib/providers/registry", () => ({
  getSocialDataProvider: () => ({ searchPosts: mocks.searchPosts, batchLookupPosts: mocks.batchLookupPosts }),
}));
vi.mock("@/lib/discovery/query-claim", () => ({
  claimLiveSearchQuery: vi.fn(async () => ({ queryHash: "claim" })),
  completeLiveSearchQuery: vi.fn(async () => undefined),
}));
vi.mock("@/lib/ingestion/pipeline", () => ({
  assertCollectionAllowed: vi.fn(async () => undefined),
  ingestNormalizedBatch: mocks.ingest,
  recordProviderUsage: vi.fn(async () => null),
}));
vi.mock("@/lib/intelligence/grok-json", () => ({
  callGrokStructuredJson: mocks.chat,
  sanitizeUntrustedBlock: (text: string) => text,
}));
vi.mock("@/lib/intelligence/performance", () => ({
  qualifyExceptionalPerformance: mocks.qualify,
}));
vi.mock("@/lib/intelligence/qualified-archive", () => ({
  loadRecentlyQualifiedArchive: mocks.qualifiedArchive,
}));
vi.mock("@/lib/config/intelligence-policy", () => ({
  getIntelligencePolicy: vi.fn(async () => ({
    initialSearchQueries: 2, minVerifiedSources: 3, maxResultsPerSearch: 8,
    maxSearchTurns: 1, discoveryCooldownHours: 4, enableAdaptiveRefinement: true,
  })),
}));

import { runAutonomousIntelligenceResearch } from "@/lib/intelligence/engine";

const measuredAt = "2026-12-09T12:00:00.000Z";
const publishedAt = "2026-12-08T12:00:00.000Z";
const usage = { estimatedCostUsd: 0.015 };

function buildLiveResult() {
  const posts: NormalizedPost[] = [];
  const profiles: NormalizedProfile[] = [];
  for (const author of [1, 2, 3, 4]) {
    const id = `213000000000000000${author}`;
    const handle = `maker${author}`;
    const authorExternalId = `handle:${handle}`;
    const canonicalUrl = `https://x.com/${handle}/status/${id}`;
    const provenance = { provider: "xai_grok", endpoint: "/responses", fetchedAt: measuredAt };
    profiles.push({
      platformSlug: "x", externalId: authorExternalId, username: handle, displayName: null,
      bio: null, verifiedType: null, profileImageUrl: null, canonicalUrl: `https://x.com/${handle}`,
      isProtected: false, followersCount: 1500, followingCount: null, postCount: null,
      listedCount: null, accountCreatedAt: null, observedAt: measuredAt, provenance,
    });
    posts.push({
      platformSlug: "x", externalId: id, authorExternalId, authorUsername: handle,
      text: `Original sample ${author} with concrete insights about search rankings and a fresh tactic to try.`,
      contentFormat: "text", postType: "original", language: "en", publishedAt,
      conversationId: null, referencedPostExternalId: null, canonicalUrl, hasMedia: false,
      mediaTypes: [], entities: { hashtags: [], mentions: [], urls: [] },
      metrics: {
        observedAt: measuredAt, impressions: 14_000, likes: 175, reposts: 9, replies: null,
        quotes: null, bookmarks: null, rawMetricKeys: ["impression_count", "like_count", "repost_count"],
      },
      provenance: { ...provenance, citationUrl: canonicalUrl },
    });
  }
  return { posts, profiles, usage };
}

describe("live performance research flow", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T12:01:00.000Z"));
    vi.clearAllMocks();
    const live = buildLiveResult();
    mocks.searchPosts.mockResolvedValue(live);
    mocks.batchLookupPosts.mockResolvedValue({ posts: [], profiles: [], usage });
    mocks.archiveRows.mockResolvedValue({ data: [], error: null });
    mocks.qualifiedArchive.mockResolvedValue([]);
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table !== "posts") throw new Error(`Unexpected read from ${table}`);
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        gte() { return chain; },
        or() { return chain; },
        textSearch() { return chain; },
        order() { return chain; },
        limit: mocks.archiveRows,
      };
      return chain;
    });
    mocks.ingest.mockResolvedValue({ discoveredAuthorExternalIds: [], uniqueNewPosts: 3, duplicatePostsUpdated: 0 });
    mocks.chat.mockImplementation(async ({ operation, schema, userPrompt }) => {
      const content = operation === "intelligence_plan_intent"
        ? { coreSubject: "search rankings", initialQueries: ["search rankings experiments", "search optimization case studies"], needsFreshLiveSearch: false, preferUnknownCreators: true }
        : operation === "intelligence_semantic_relevance_gate"
          ? {
              evaluations: live.posts.map(({ externalId }) => ({
                externalId, relevanceLevel: "central", relevanceScore: 90,
                satisfiesObjective: true, reason: "Relevant example.",
              })),
              refinedQuery: "search rankings technical experiments",
            }
          : {
              keyDiscoveries: [{
                finding: "Concrete ranking experiments set up a clear example.",
                observedEvidence: "A cited post describes a concrete experiment.",
                sourceUrls: ["S1"],
              }],
            };
      expect(userPrompt).toBeTruthy();
      return { data: schema.parse(content), costUsd: 0.001, model: "grok-test" };
    });
  });

  it("runs live discovery and persists only performance-qualified posts", async () => {
    mocks.qualify.mockImplementation(async (sources: RelevanceEvaluatedPost[]) => ({
      qualified: sources.slice(0, 3).map((source): QualifiedPerformanceSource => ({
        ...source,
        impressions: 15_000,
        metricsObservedAt: measuredAt,
        performanceQualification: {
          version: 1, method: "absolute_threshold", metric: "views", value: 15_000, floor: 10_000,
          observedAt: measuredAt, postId: source.externalId, followers: 1500,
          authorUsername: source.authorUsername, authorVerification: "named_citation",
        },
      })),
      usage: [],
    }));

    const result = await runAutonomousIntelligenceResearch({ prompt: "Find strong search ranking posts" });
    expect(mocks.searchPosts.mock.calls[0]?.[0]).toBe("search rankings");
    expect(mocks.searchPosts).toHaveBeenCalledWith(
      "search rankings experiments", expect.objectContaining({ performanceGoal: "smaller_creators" }),
    );
    expect(new Set(mocks.searchPosts.mock.calls.map(([query]) => query)).size).toBe(3);
    expect(result.report.evidenceStatus).toBe("grounded");
    expect(result.verifiedSources).toHaveLength(3);
    expect(result.reusedDbCount).toBe(0);
    expect(mocks.qualifiedArchive).not.toHaveBeenCalled();
    expect(mocks.qualify).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ audience: "any" }));
    const saved = mocks.ingest.mock.calls[0]?.[0].posts as NormalizedPost[];
    expect(saved).toHaveLength(3);
    expect(saved[0]?.metrics.impressions).toBe(15_000);
    expect(saved[0]?.provenance.performanceQualification?.value).toBe(15_000);
  });

  it("synthesizes one content spotlight when only one post qualifies for the content ideas mission", async () => {
    mocks.qualify.mockImplementation(async (sources: RelevanceEvaluatedPost[]) => ({
      qualified: sources.slice(0, 1).map((source): QualifiedPerformanceSource => ({
        ...source,
        performanceQualification: {
          version: 1, method: "absolute_threshold", metric: "views", value: 14_000, floor: 10_000,
          observedAt: measuredAt, postId: source.externalId, followers: 1500,
          authorUsername: source.authorUsername, authorVerification: "named_citation",
        },
      })),
      usage: [],
    }));
    const standardResponse = mocks.chat.getMockImplementation()!;
    mocks.chat.mockImplementation(async (request) => {
      if (!request.operation.startsWith("intelligence_synthesize_report")) return standardResponse(request);
      expect(request.systemPrompt).toContain("Suggest one specific topic to try");
      const copiedHook = "with concrete insights about search rankings and a fresh tactic to try";
      return {
        data: request.schema.parse({
          contentOpportunities: [{
            proposedTopic: "Walk through a ranking experiment",
            suggestedHook: request.operation.endsWith("_retry") ? "Here’s a test you can repeat" : copiedHook,
            recommendedFormat: "Annotated walkthrough",
            supportingResearch: "One cited post describes a ranking experiment.",
            supportingSourceUrls: ["S1"],
          }],
          keyDiscoveries: [{
            finding: "Ranking experiments are a trend",
            observedEvidence: "Only one example",
            sourceUrls: ["S1"],
          }],
        }),
        costUsd: 0.001,
        model: "grok-test",
      };
    });

    const result = await runAutonomousIntelligenceResearch({
      prompt: "Find a useful idea about search rankings",
      agentType: "agent_content_opportunities",
      bypassCache: true,
    });

    expect(result.verifiedSources).toHaveLength(1);
    expect(result.report.evidenceStatus).toBe("grounded");
    expect(result.report.keyDiscoveries).toEqual([]);
    expect(result.report.contentOpportunities).toMatchObject([{
      proposedTopic: "Walk through a ranking experiment",
      suggestedHook: "Here’s a test you can repeat",
      supportingSourceUrls: [result.verifiedSources[0]!.canonicalUrl],
    }]);
  });

  it("expands the search when no posts qualify and publishes no conclusions", async () => {
    const comparisonPasses: string[][] = [];
    mocks.qualify.mockImplementation(async (_sources, options) => {
      if (options.maxAuthorLookups > 0) comparisonPasses.push([...options.excludeLookupAuthors]);
      return {
        qualified: [],
        usage: [],
        lookupAuthors: comparisonPasses.length === 1 && options.maxAuthorLookups > 0 ? ["maker1"] : [],
      };
    });
    const result = await runAutonomousIntelligenceResearch({ prompt: "Find standout posts about search rankings on X." });
    expect(mocks.searchPosts).toHaveBeenCalledTimes(4);
    expect(result.searchRounds.some((round) => round.purpose === "refinement")).toBe(true);
    expect(mocks.searchPosts.mock.calls.at(-1)?.[1].startTime).toBe("2026-11-25T12:01:00.000Z");
    expect(comparisonPasses).toEqual([[], ["maker1"]]);
    expect(result.report.evidenceStatus).toBe("insufficient");
    expect(result.verifiedSources).toHaveLength(0);
    expect(mocks.ingest).not.toHaveBeenCalled();
  });

  it("reuses an earlier qualified measurement after live search without refreshing or reingesting it", async () => {
    const original = buildLiveResult().posts[0]!;
    const earlier = "2026-12-09T11:00:00.000Z";
    mocks.qualify.mockResolvedValue({ qualified: [], usage: [] });
    mocks.qualifiedArchive.mockImplementation(async () => {
      expect(mocks.searchPosts.mock.calls.length).toBeGreaterThanOrEqual(3);
      return [{
        candidate: {
          externalId: original.externalId, authorUsername: original.authorUsername,
          authorDisplayName: null, authorBio: null, authorFollowersCount: 1500,
          text: original.text, publishedAt: original.publishedAt, canonicalUrl: original.canonicalUrl,
          citationUrl: original.canonicalUrl, contentFormat: "text", postType: "original",
          impressions: 24_000, likes: 180, reposts: 9, replies: null, quotes: null, bookmarks: null,
          engagementTotal: 189, outlierScore: null, metricsObservedAt: earlier,
          origin: "database_reused", queryOrigin: "search rankings",
        },
        proof: {
          version: 1, method: "absolute_threshold", metric: "views", value: 24_000, floor: 10_000,
          observedAt: earlier, postId: original.externalId, followers: 1500,
          authorUsername: original.authorUsername, authorVerification: "named_citation",
        },
      }];
    });
    const standardResponse = mocks.chat.getMockImplementation()!;
    mocks.chat.mockImplementation(async (request) => {
      if (!request.operation.startsWith("intelligence_synthesize_report")) return standardResponse(request);
      expect(request.userPrompt).toContain(`observedAt="${earlier}"`);
      expect(request.userPrompt).toContain("earlier_verified_observation");
      return {
        data: request.schema.parse({
          winningHooks: [{
            hookPattern: "Open with one testable change",
            exampleAngle: "Name the search problem before describing the tactic.",
            whyItWorks: "A concrete before-and-after gives people something to try.",
            sourceUrls: ["S1"],
          }],
        }),
        costUsd: 0.001,
        model: "grok-test",
      };
    });

    const result = await runAutonomousIntelligenceResearch({ prompt: "Find standout posts about search rankings on X." });
    expect(result.report.evidenceStatus).toBe("grounded");
    expect(result.report.evidenceNote).toContain("verified measurement from earlier research");
    expect(result.report.recurringNarratives).toEqual([]);
    expect(result.reusedDbCount).toBe(1);
    expect(result.verifiedSources).toMatchObject([{
      externalId: original.externalId, origin: "database_reused",
      performanceQualification: { observedAt: earlier, value: 24_000 },
    }]);
    expect(mocks.ingest).not.toHaveBeenCalled();
  });

  it("does not use indexed measurements if no live search completes", async () => {
    mocks.searchPosts.mockRejectedValue(new DOMException("Aborted", "TimeoutError"));
    mocks.qualify.mockResolvedValue({ qualified: [], usage: [] });
    const result = await runAutonomousIntelligenceResearch({ prompt: "Find strong search ranking posts" });
    expect(mocks.qualifiedArchive).not.toHaveBeenCalled();
    expect(result.report.evidenceStatus).toBe("unavailable");
  });

  it("uses the remaining retrieval slot to recheck a strong indexed lead and reports partial coverage", async () => {
    const archiveId = "2130000000000011111";
    mocks.searchPosts.mockRejectedValueOnce(new DOMException("Aborted", "TimeoutError"));
    mocks.archiveRows.mockResolvedValue({
      data: [{
        external_id: archiveId,
        canonical_url: `https://x.com/indexed/status/${archiveId}`,
        profiles: { username: "indexed" },
      }],
      error: null,
    });
    mocks.qualify.mockResolvedValue({ qualified: [], usage: [] });
    const result = await runAutonomousIntelligenceResearch({ prompt: "Find strong search ranking posts" });
    expect(mocks.searchPosts).toHaveBeenCalledTimes(3);
    expect(mocks.batchLookupPosts).toHaveBeenCalledOnce();
    expect(mocks.batchLookupPosts).toHaveBeenCalledWith([archiveId], expect.objectContaining({ timeoutMs: 39_000 }));
    expect(result.report.evidenceStatus).toBe("insufficient");
    expect(result.report.evidenceNote).toContain("No posts met the evidence standard for strong performance.");
    expect(result.report.evidenceNote).toContain("Some searches did not finish");
  });

  it("reserves two checks for one strongly measured post with unknown author and audience", async () => {
    const sample = buildLiveResult();
    const post = sample.posts[0]!;
    const neutralUrl = `https://x.com/i/status/${post.externalId}`;
    mocks.searchPosts.mockResolvedValue({
      posts: [{ ...post, canonicalUrl: neutralUrl, provenance: { ...post.provenance, citationUrl: neutralUrl } }],
      profiles: [{ ...sample.profiles[0], followersCount: null }],
      usage,
    });
    mocks.qualify.mockResolvedValue({ qualified: [], usage: [] });
    await runAutonomousIntelligenceResearch({ prompt: "Find strong search ranking posts" });
    const comparisonCalls = mocks.qualify.mock.calls.filter(([, options]) => options.maxAuthorLookups > 0);
    expect(comparisonCalls[0]?.[1].maxAuthorLookups).toBe(2);
    expect(comparisonCalls.reduce((sum, [, options]) => sum + options.maxAuthorLookups, 0)).toBe(4);
  });
});
