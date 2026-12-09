import { describe, expect, it } from "vitest";
import { XaiGrokProvider } from "@/lib/providers/xai-grok/client";
import { ProviderError } from "@/lib/providers/types";

const MOCK_XAI_KEY = "xai-test-key-1234567890abcdef";

describe("xAI Grok Responses API (x_search) Provider Adapter", () => {
  it("extracts grounded English X posts verified against citation URLs and keeps unobserved metrics NULL", async () => {
    const provider = new XaiGrokProvider({
      apiKey: MOCK_XAI_KEY,
      fetchFn: async (input, init) => {
        expect(String(input)).toBe("https://api.x.ai/v1/responses");
        const sent = JSON.parse(String(init?.body ?? "{}"));
        expect(sent.tools[0].type).toBe("x_search");

        return new Response(
          JSON.stringify({
            citations: [
              "https://x.com/seoexpert/status/1899999999999999001",
            ],
            output_text: JSON.stringify({
              posts: [
                {
                  external_id: "1899999999999999001",
                  url: "https://x.com/seoexpert/status/1899999999999999001",
                  author_username: "seoexpert",
                  author_display_name: "SEO Expert",
                  author_followers_count: 14200,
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
                  // Uncited ID must be dropped when citations are present
                  external_id: "1899999999999999999",
                  url: "https://x.com/fake/status/1899999999999999999",
                  author_username: "fake",
                  text: "Hallucinated post",
                  language: "en",
                },
              ],
            }),
            usage: {
              server_side_tool_usage_details: { x_posts_fetched: 2 },
            },
          }),
          { status: 200 }
        );
      },
    });

    const res = await provider.searchPosts("SEO audits");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0]?.externalId).toBe("1899999999999999001");
    expect(res.posts[0]?.canonicalUrl).toBe(
      "https://x.com/seoexpert/status/1899999999999999001"
    );
    expect(res.posts[0]?.metrics.replies).toBeNull();
    expect(res.posts[0]?.metrics.bookmarks).toBeNull();
    expect(res.posts[0]?.metrics.likes).toBe(112);
    expect(res.usage.provider).toBe("xai_grok");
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
