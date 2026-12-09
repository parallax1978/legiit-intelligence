import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedPost, NormalizedProfile } from "@/lib/providers/types";
import type { QualifiedPerformanceSource, RelevanceEvaluatedPost } from "@/lib/intelligence/types";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  searchPosts: vi.fn(),
  chat: vi.fn(),
  qualify: vi.fn(),
  ingest: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleClient: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));
vi.mock("@/lib/providers/registry", () => ({
  getSocialDataProvider: () => ({ searchPosts: mocks.searchPosts }),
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
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table !== "posts") throw new Error(`Unexpected read from ${table}`);
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        gte() { return chain; },
        textSearch() { return chain; },
        order() { return chain; },
        limit: async () => ({ data: [], error: null }),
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
    expect(mocks.searchPosts).toHaveBeenCalledWith(
      "search rankings experiments", expect.objectContaining({ performanceGoal: "smaller_creators" }),
    );
    expect(result.report.evidenceStatus).toBe("grounded");
    expect(result.verifiedSources).toHaveLength(3);
    expect(result.reusedDbCount).toBe(0);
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
      expect(request.systemPrompt).toContain("Suggest one topic to try");
      return {
        data: request.schema.parse({
          contentOpportunities: [{
            proposedTopic: "Walk through a ranking experiment",
            suggestedHook: "Here’s a test you can repeat",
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
});
