import { describe, expect, it } from "vitest";
import { XaiGrokProvider } from "@/lib/providers/xai-grok/client";
import { ProviderError } from "@/lib/providers/types";

const MOCK_XAI_KEY = "xai-test-key-1234567890abcdef";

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
                        url: "https://x.com/i/status/1899999999999999001",
                      },
                    ],
                    text: JSON.stringify({
                      posts: [
                        {
                          external_id: "1899999999999999001",
                          url: "https://x.com/seoexpert/status/1899999999999999001",
                          author_username: "seoexpert",
                          author_display_name: "SEO Expert",
                          author_bio: "Technical SEO consultant",
                          author_followers_count: null,
                          text: "Technical SEO audits still outperform generic content calendars.",
                          published_at: "2026-12-08T12:00:00Z",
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
                          external_id: "1899999999999999002",
                          url: "https://x.com/esuser/status/1899999999999999002",
                          author_username: "esuser",
                          text: "Hola mundo SEO",
                          language: "es",
                        },
                        {
                          // Uncited ID must be dropped when citations are present
                          external_id: "1899999999999999999",
                          url: "https://x.com/fake/status/1899999999999999999",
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
    expect(res.posts[0]?.externalId).toBe("1899999999999999001");
    expect(res.posts[0]?.canonicalUrl).toBe(
      "https://x.com/seoexpert/status/1899999999999999001"
    );
    expect(res.posts[0]?.metrics.replies).toBeNull();
    expect(res.posts[0]?.metrics.bookmarks).toBeNull();
    expect(res.posts[0]?.metrics.likes).toBe(112);
    expect(res.usage.provider).toBe("xai_grok");
    expect(res.usage.estimatedCostUsd).toBeCloseTo(0.062289, 5);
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
