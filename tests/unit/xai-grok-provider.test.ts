import { describe, expect, it } from "vitest";
import { XaiGrokProvider } from "@/lib/providers/xai-grok/client";
import { ProviderError } from "@/lib/providers/types";

const MOCK_XAI_KEY = "xai-test-key-1234567890abcdef";
const POST_TIME = Date.now() - 3_600_000;
const snowflakeId = (time: number, sequence = 1n) =>
  (((BigInt(time) - 1_288_834_974_657n) << 22n) + sequence).toString();
const SEO_POST_ID = snowflakeId(POST_TIME);

function samplePost(id: string) {
  return {
    external_id: id,
    url: `https://x.com/seoexpert/status/${id}`,
    author_username: "seoexpert",
    text: "Technical SEO audits still outperform generic content calendars.",
    language: "en",
  };
}

function providerWithPosts(
  posts: ReturnType<typeof samplePost>[],
  citations: string[],
  unavailableIds?: string[]
) {
  return new XaiGrokProvider({
    apiKey: MOCK_XAI_KEY,
    fetchFn: async () => Response.json({
      output_text: JSON.stringify({ posts, unavailable_ids: unavailableIds }),
      citations,
      usage: { server_side_tool_usage_details: { x_posts_fetched: posts.length } },
    }),
  });
}

describe("xAI Grok Responses API (x_search) Provider Adapter", () => {
  it("enforces tool_choice=required + strict JSON schema, cross-checks citations, filters non-English, and keeps unobserved metrics NULL", async () => {
    const provider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async (input, init) => {
        expect(String(input)).toBe("https://api.x.ai/v1/responses");
        const sent = JSON.parse(String(init?.body ?? "{}"));
        expect(sent.tools[0].type).toBe("x_search");
        expect(sent.tool_choice).toBe("required");
        expect(sent.text?.format?.type).toBe("json_schema");
        expect(sent.text?.format?.strict).toBe(true);

        return new Response(
          JSON.stringify({
            output: [
              {
                type: "message",
                content: [
                  {
                    type: "output_text",
                    annotations: [
                      {
                        type: "url_citation",
                        url: `https://x.com/i/status/${SEO_POST_ID}`,
                      },
                    ],
                    text: JSON.stringify({
                      posts: [
                        {
                          external_id: SEO_POST_ID,
                          url: `https://x.com/seoexpert/status/${SEO_POST_ID}`,
                          author_username: "seoexpert",
                          author_display_name: "SEO Expert",
                          author_bio: "Technical SEO consultant",
                          author_followers_count: null,
                          text: "Technical SEO audits still outperform generic content calendars.",
                          published_at: null,
                          language: "en",
                          content_format: "text",
                          post_type: "original",
                          impressions: 9500,
                          likes: 112,
                          replies: null,
                          reposts: 19,
                          quotes: null,
                          bookmarks: null,
                        },
                        {
                          // Non-English must be filtered
                          external_id: snowflakeId(POST_TIME, 2n),
                          url: `https://x.com/esuser/status/${snowflakeId(POST_TIME, 2n)}`,
                          author_username: "esuser",
                          text: "Hola mundo SEO",
                          language: "es",
                        },
                        {
                          external_id: snowflakeId(POST_TIME, 3n),
                          url: `https://x.com/fake/status/${snowflakeId(POST_TIME, 3n)}`,
                          author_username: "fake",
                          text: "Uncited post",
                          language: "en",
                        },
                      ],
                    }),
                  },
                ],
              },
            ],
            usage: {
              cost_in_usd_ticks: 622890000,
              server_side_tool_usage_details: { x_posts_fetched: 3 },
            },
          }),
          { status: 200 }
        );
      },
    });

    const res = await provider.searchPosts("SEO audits");
    expect(res.posts).toHaveLength(1);
    expect(res.filteredNonEnglishCount).toBe(1);
    expect(res.posts[0]?.externalId).toBe(SEO_POST_ID);
    const citationUrl = `https://x.com/i/status/${SEO_POST_ID}`;
    expect(res.posts[0]?.canonicalUrl).toBe(citationUrl);
    expect(res.posts[0]?.provenance.citationUrl).toBe(citationUrl);
    expect(res.posts[0]?.publishedAt).toBe(new Date(POST_TIME).toISOString());
    expect(res.posts[0]?.metrics.replies).toBeNull();
    expect(res.posts[0]?.metrics.bookmarks).toBeNull();
    expect(res.posts[0]?.metrics.likes).toBe(112);
    expect(res.usage.provider).toBe("xai_grok");
    expect(res.usage.estimatedCostUsd).toBeCloseTo(0.062289, 5);
  });

  it.each([
    { citations: [] },
    { citations: [`https://example.com/https://x.com/seoexpert/status/${SEO_POST_ID}`] },
    { citations: [`https://x.com/anotherauthor/status/${SEO_POST_ID}`, `https://x.com/i/status/${SEO_POST_ID}`] },
  ])("does not accept unverifiable citations ($citations)", async ({ citations }) => {
    const provider = providerWithPosts([samplePost(SEO_POST_ID)], citations);
    const result = await provider.searchPosts("Technical SEO");
    expect(result.posts).toEqual([]);
    expect(result.profiles).toEqual([]);
    expect(result.usage.xPostsFetched).toBe(1);
  });

  it("normalizes a cited media permalink and an explicit English label", async () => {
    const post = { ...samplePost(SEO_POST_ID), language: "English" };
    const provider = providerWithPosts([post], [`${post.url}/photo/1?src=share`]);
    const result = await provider.searchPosts("Technical SEO");

    expect(result.posts).toHaveLength(1);
    expect(result.posts[0]?.canonicalUrl).toBe(post.url);
    expect(result.posts[0]?.provenance.citationUrl).toBe(post.url);
  });

  it("directs a smaller-creator search toward observed engagement instead of topical mentions", async () => {
    const provider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async (_input, init) => {
        const request = JSON.parse(String(init?.body));
        expect(request.input).toBe("Topic: Technical SEO");
        expect(request.instructions).toContain("engagement ranking");
        expect(request.instructions).toContain("Keep numeric targets and research instructions outside the tool's search text");
        expect(request.instructions).toContain("10000 observed views");
        expect(request.instructions).toContain("A separate check will qualify the evidence");
        expect(request.instructions).toContain("25000");
        return Response.json({ output_text: '{"posts":[]}' });
      },
    });

    await provider.searchPosts("Technical SEO", { performanceGoal: "smaller_creators" });
  });

  it("uses date and cursor bounds for search results", async () => {
    const future = snowflakeId(Date.now() + 3_600_000);
    const second = snowflakeId(POST_TIME + 1);
    const third = snowflakeId(POST_TIME + 2);
    const posts = [SEO_POST_ID, second, third, future].map(samplePost);
    const provider = providerWithPosts(posts, posts.map((post) => post.url));

    const result = await provider.searchPosts("Technical SEO", { sinceId: SEO_POST_ID });
    expect(result.posts.map((post) => post.externalId)).toEqual([second, third]);
    expect(result.newestId).toBe(third);
    expect(result.oldestId).toBe(second);
  });

  it("refreshes only requested cited posts and does not infer deletions from model output", async () => {
    const unrequested = snowflakeId(POST_TIME, 2n);
    const missing = snowflakeId(POST_TIME, 3n);
    const posts = [SEO_POST_ID, unrequested].map(samplePost);
    const provider = providerWithPosts(posts, posts.map((post) => post.url), [missing, SEO_POST_ID]);

    const result = await provider.batchLookupPosts([SEO_POST_ID, missing]);
    expect(result.posts.map((post) => post.externalId)).toEqual([SEO_POST_ID]);
    expect(result.unavailablePostIds).toEqual([]);
  });

  it("rejects memorized profile responses when x_users_fetched is 0 and accepts live x_user_search profiles", async () => {
    const zeroFetchProvider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            output_text: JSON.stringify({
              found: true,
              protected: false,
              username: "levelsio",
              display_name: "Memorized",
              bio: "From memory",
              followers_count: 300000,
              following_count: 100,
              post_count: 1000,
              verified_type: null,
            }),
            usage: {
              server_side_tool_usage_details: { x_users_fetched: 0 },
            },
          }),
          { status: 200 }
        ),
    });

    const rejected = await zeroFetchProvider.lookupProfileByUsername("levelsio");
    expect(rejected.profile).toBeNull();

    const liveProvider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            output_text: JSON.stringify({
              found: true,
              protected: false,
              username: "levelsio",
              display_name: "Pieter Levels",
              bio: "Indie maker",
              followers_count: 999102,
              following_count: null,
              post_count: null,
              verified_type: "Blue Verified",
            }),
            usage: {
              cost_in_usd_ticks: 350500000,
              server_side_tool_usage_details: { x_users_fetched: 3 },
            },
          }),
          { status: 200 }
        ),
    });

    const accepted = await liveProvider.lookupProfileByUsername("levelsio");
    expect(accepted.profile?.followersCount).toBe(999102);
    expect(accepted.profile?.followingCount).toBeNull();
    expect(accepted.profile?.verifiedType).toBe("Blue Verified");
  });

  it("requires native profile evidence before strict audience lookup accepts a follower count", async () => {
    const profile = { found: true, protected: false, username: "seoexpert", followers_count: 1_234 };
    const lookup = (body: Record<string, unknown>, attributes = profile) =>
      new XaiGrokProvider({
        apiKey: MOCK_XAI_KEY,
        fetchFn: async () => Response.json({ output_text: JSON.stringify(attributes), ...body }),
      }).lookupProfileByUsername("seoexpert", { requireNativeEvidence: true });

    expect((await lookup({})).profile).toBeNull();
    expect((await lookup({ citations: ["https://x.com/someone_else"] })).profile).toBeNull();
    expect((await lookup({ citations: ["https://x.com/seoexpert"] }, { ...profile, protected: true })).profile).toBeNull();
    expect((await lookup({ citations: ["https://x.com/seoexpert"] })).profile?.followersCount).toBe(1_234);
  });

  it("maps xAI credit-exhausted HTTP 403 to non-retryable CREDITS_EXHAUSTED ProviderError", async () => {
    const provider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            code: "permission-denied",
            error:
              "Your team has either used all available credits or reached its monthly spending limit.",
          }),
          { status: 403 }
        ),
    });

    await expect(provider.searchPosts("seo")).rejects.toMatchObject({
      code: "CREDITS_EXHAUSTED",
      retryable: false,
    });
    await expect(provider.searchPosts("seo")).rejects.toBeInstanceOf(ProviderError);
  });
});
