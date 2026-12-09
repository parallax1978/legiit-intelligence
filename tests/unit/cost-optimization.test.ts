import { describe, expect, it } from "vitest";
import { computeCostBreakdown, resolveModelForTask } from "@/lib/intelligence/model-router";
import {
  computeSemanticCacheKey,
  deterministicPreFilterCandidates,
  isCandidateFresh,
  normalizeResearchPrompt,
  resolveCacheTtlHours,
} from "@/lib/intelligence/cache-utils";
import { XaiGrokProvider } from "@/lib/providers/xai-grok/client";
import type { CandidateSourcePost } from "@/lib/intelligence/types";

function makeCandidate(overrides: Partial<CandidateSourcePost> = {}): CandidateSourcePost {
  return {
    externalId: "1900000000000000001",
    authorUsername: "seobuilder",
    authorDisplayName: "SEO Builder",
    authorBio: "Technical SEO practitioner",
    authorFollowersCount: 4200,
    text: "Our latest technical SEO audit showed internal linking and clean schema lifted organic clicks 42% in 30 days.",
    publishedAt: new Date().toISOString(),
    canonicalUrl: "https://x.com/seobuilder/status/1900000000000000001",
    contentFormat: "text",
    postType: "original",
    impressions: 12000,
    likes: 180,
    replies: 22,
    reposts: 35,
    quotes: 6,
    bookmarks: 95,
    engagementTotal: 243,
    outlierScore: null,
    origin: "live_x_search",
    queryOrigin: "technical SEO",
    ...overrides,
  };
}

describe("xAI Grok Cost Model Router & Accounting", () => {
  it("distinguishes provider-reported cost_in_usd_ticks from estimated token+tool costs", () => {
    const reported = computeCostBreakdown({
      model: "grok-4.20-0309-non-reasoning",
      inputTokens: 10_000,
      cachedTokens: 2_000,
      outputTokens: 1_500,
      xPostsFetched: 8,
      costInUsdTicks: 623_450_000, // $0.062345
    });
    expect(reported.costSource).toBe("provider_reported");
    expect(reported.actualCostUsd).toBe(0.062345);
    expect(reported.estimatedCostUsd).toBe(0.062345);

    const estimated = computeCostBreakdown({
      model: "grok-4.20-0309-non-reasoning",
      inputTokens: 10_000, // 8k uncached ($0.010) + 2k cached ($0.0004)
      cachedTokens: 2_000,
      outputTokens: 2_000, // $0.005
      reasoningTokens: 0,
      xPostsFetched: 8, // $0.040
      xUsersFetched: 1, // $0.010
    });
    expect(estimated.costSource).toBe("estimated");
    expect(estimated.actualCostUsd).toBeNull();
    // 0.01 + 0.0004 + 0.005 + 0.04 + 0.01 = 0.0654
    expect(estimated.estimatedCostUsd).toBe(0.0654);
  });

  it("routes fast tasks to base non-reasoning model and respects optional synthesis override", () => {
    expect(resolveModelForTask("intent_plan")).toBe("grok-4.20-0309-non-reasoning");
    expect(resolveModelForTask("relevance_gate")).toBe("grok-4.20-0309-non-reasoning");
    expect(resolveModelForTask("report_synthesis")).toBe("grok-4.20-0309-non-reasoning");
  });
});

describe("Semantic Cache Keys & Deterministic Pre-Filter", () => {
  it("normalizes semantically equivalent phrasing into identical cache keys", () => {
    const a = computeSemanticCacheKey("Please show me SEO topics generating high engagement?");
    const b = computeSemanticCacheKey("SEO topics generating high engagement");
    expect(a.normalizedPrompt).toBe("seo topics generating high engagement");
    expect(a.cacheKey).toBe(b.cacheKey);

    const withBiz = computeSemanticCacheKey("SEO topics generating high engagement", {
      businessDescription: "SEO marketplace for agencies",
    });
    expect(withBiz.cacheKey).not.toBe(a.cacheKey);
    expect(normalizeResearchPrompt("Could you give me AI trends!")).toBe("ai trends");
  });

  it("assigns 6h TTL for trending/controversial queries and 24h TTL for evergreen strategy queries", () => {
    expect(resolveCacheTtlHours("What controversial AI opinions are viral right now?")).toBe(6);
    expect(resolveCacheTtlHours("What content hooks consistently work for B2B founders?")).toBe(24);
  });

  it("filters obvious stubs, giveaway spam, and duplicate posts with zero AI calls", () => {
    const candidates: CandidateSourcePost[] = [
      makeCandidate({ externalId: "1" }),
      makeCandidate({ externalId: "1" }), // duplicate ID
      makeCandidate({ externalId: "2", text: "Check this out https://t.co/abc #SEO" }), // pure link stub
      makeCandidate({
        externalId: "3",
        text: "Retweet to win! Drop your wallet for our free airdrop giveaway #SEO",
      }), // giveaway spam
      makeCandidate({
        externalId: "4",
        authorUsername: "copybot",
        text: "Our latest technical SEO audit showed internal linking and clean schema lifted organic clicks 42% in 30 days.",
      }), // copy-pasted text duplicate
      makeCandidate({
        externalId: "5",
        authorUsername: "searchanalyst",
        text: "Google March core update rewarded sites with first-hand data tables and original experiments over generic AI listicles.",
      }),
    ];

    const { kept, droppedNoiseCount } = deterministicPreFilterCandidates(candidates);
    expect(kept.map((c) => c.externalId)).toEqual(["1", "5"]);
    expect(droppedNoiseCount).toBe(4);
  });

  it("evaluates candidate freshness accurately", () => {
    const freshIso = new Date(Date.now() - 12 * 3_600_000).toISOString();
    const staleIso = new Date(Date.now() - 200 * 3_600_000).toISOString();
    expect(isCandidateFresh(freshIso, 72)).toBe(true);
    expect(isCandidateFresh(staleIso, 72)).toBe(false);
  });
});

describe("XaiGrokProvider Full Token & Tool Telemetry Capture", () => {
  it("extracts input, cached, output, reasoning tokens, x_search counts, and actual provider cost", async () => {
    const publishedAt = Date.now() - 3_600_000;
    const postId = ((BigInt(publishedAt) - 1_288_834_974_657n) << 22n).toString();
    const postUrl = `https://x.com/seopro/status/${postId}`;
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          id: "resp_cost_test",
          output_text: JSON.stringify({
            posts: [
              {
                external_id: postId,
                url: postUrl,
                author_username: "seopro",
                author_display_name: "SEO Pro",
                author_bio: "Organic growth",
                author_followers_count: 14500,
                text: "Technical SEO internal link pruning doubled crawl efficiency across 12 client domains.",
                language: "en",
                content_format: "text",
                post_type: "original",
                impressions: 24000,
                likes: 310,
                replies: 28,
                reposts: 54,
                quotes: 9,
                bookmarks: 190,
              },
            ],
          }),
          citations: [postUrl],
          usage: {
            input_tokens: 9600,
            output_tokens: 1120,
            input_tokens_details: { cached_tokens: 1920 },
            output_tokens_details: { reasoning_tokens: 0 },
            cost_in_usd_ticks: 584_200_000,
            server_side_tool_usage_details: {
              x_search_calls: 1,
              x_posts_fetched: 8,
              x_users_fetched: 0,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const provider = new XaiGrokProvider({
      apiKey: "xai-test-key-1234567890abcdef",
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    const result = await provider.searchPosts("technical SEO internal links");
    expect(result.posts).toHaveLength(1);
    expect(result.usage.modelName).toBe("grok-4.20-0309-non-reasoning");
    expect(result.usage.tokensIn).toBe(9600);
    expect(result.usage.cachedTokens).toBe(1920);
    expect(result.usage.tokensOut).toBe(1120);
    expect(result.usage.reasoningTokens).toBe(0);
    expect(result.usage.xSearchCalls).toBe(1);
    expect(result.usage.xPostsFetched).toBe(8);
    expect(result.usage.actualCostUsd).toBe(0.05842);
    expect(result.usage.estimatedCostUsd).toBe(0.05842);
    expect(result.usage.costSource).toBe("provider_reported");
  });
});

describe("Owner-Configurable Intelligence & Collection Policy", () => {
  it("validates all admin presets and rejects out-of-bounds configuration values", async () => {
    const { IntelligencePolicySchema, INTELLIGENCE_POLICY_PRESETS } = await import(
      "@/lib/config/intelligence-policy"
    );

    for (const preset of Object.values(INTELLIGENCE_POLICY_PRESETS)) {
      const parsed = IntelligencePolicySchema.safeParse(preset.policy);
      expect(parsed.success).toBe(true);
    }

    // Disabling DB short-circuit and shared report cache (0) must be allowed
    const liveAlways = IntelligencePolicySchema.safeParse({
      dbSufficiencyMinSources: 0,
      semanticCacheTtlHours: 0,
      initialSearchQueries: 3,
      minVerifiedSources: 10,
      autoTimelineAuthorsPerDiscovery: 3,
    });
    expect(liveAlways.success).toBe(true);

    // Out-of-bounds values must fail cleanly
    expect(IntelligencePolicySchema.safeParse({ initialSearchQueries: 99 }).success).toBe(false);
    expect(IntelligencePolicySchema.safeParse({ agentRefreshHours: 0 }).success).toBe(false);
  });
});
