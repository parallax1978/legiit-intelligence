import { describe, expect, it } from "vitest";
import {
  XOfficialProvider,
  ensureEnglishQuery,
} from "@/lib/providers/x-official/client";
import {
  X_OAUTH_LEAST_PRIVILEGE_SCOPES,
  buildXOAuthAuthorizeUrl,
  exchangeXOAuthCode,
  refreshXOAuthToken,
  revokeXOAuthToken,
} from "@/lib/providers/x-official/oauth";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { PlatformInDevelopmentError, ProviderError } from "@/lib/providers/types";

const MOCK_BEARER = "AAAAAAAAAAAAAAAAAAAAAMLheAAAAAAA0%2BuSeid%2BULvsea4JtiGRiSDSJSI";

describe("Official X API v2 Provider Adapter (Isolated Test Fixtures)", () => {
  it("enforces lang:en on queries and rejects queries exceeding 512 chars", () => {
    expect(ensureEnglishQuery("seo strategy")).toBe("seo strategy lang:en");
    expect(ensureEnglishQuery("seo lang:es")).toBe("seo lang:en");
    expect(() => ensureEnglishQuery("a".repeat(520))).toThrow(ProviderError);
  });

  it("normalizes recent search results, filters non-English posts, preserves NULL missing fields, and returns pagination cursors", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      expect(url).toContain("https://api.x.com/2/tweets/search/recent");
      expect(url).toContain("lang%3Aen");
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "1800000000000000001",
              author_id: "99001",
              text: "How our agency doubled organic search traffic in 90 days.",
              lang: "en",
              created_at: "2026-12-08T10:00:00.000Z",
              public_metrics: {
                like_count: 120,
                reply_count: 14,
                retweet_count: 22,
                quote_count: 5,
                impression_count: 15000,
              },
            },
            {
              id: "1800000000000000002",
              author_id: "99001",
              text: "Contenido en español que debe filtrarse.",
              lang: "es",
              created_at: "2026-12-08T09:00:00.000Z",
            },
          ],
          includes: {
            users: [
              {
                id: "99001",
                username: "growthbuilder",
                name: "Growth Builder",
                public_metrics: { followers_count: 12400 },
              },
            ],
          },
          meta: {
            newest_id: "1800000000000000001",
            oldest_id: "1800000000000000002",
            result_count: 2,
            next_token: "cursor_abc_123",
          },
        }),
        {
          status: 200,
          headers: {
            "x-rate-limit-limit": "450",
            "x-rate-limit-remaining": "449",
            "x-rate-limit-reset": "1796800000",
          },
        }
      );
    };

    const provider = new XOfficialProvider({
      bearerToken: MOCK_BEARER,
      fetchFn: mockFetch,
    });
    const res = await provider.searchPosts("organic search");

    expect(res.posts).toHaveLength(1);
    expect(res.filteredNonEnglishCount).toBe(1);
    expect(res.nextToken).toBe("cursor_abc_123");
    expect(res.posts[0]?.canonicalUrl).toBe(
      "https://x.com/growthbuilder/status/1800000000000000001"
    );
    // bookmark_count omitted in payload MUST remain null, not 0
    expect(res.posts[0]?.metrics.bookmarks).toBeNull();
    expect(res.posts[0]?.metrics.impressions).toBe(15000);
    expect(res.usage.rateLimit.remaining).toBe(449);
  });

  it("handles HTTP 429 retry-after as retryable and HTTP 402 credit exhaustion as non-retryable", async () => {
    const provider429 = new XOfficialProvider({
      bearerToken: MOCK_BEARER,
      fetchFn: async () =>
        new Response(JSON.stringify({ detail: "Too Many Requests", retry_after: 42 }), {
          status: 429,
          headers: { "retry-after": "42" },
        }),
    });

    await expect(provider429.searchPosts("seo")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      retryable: true,
    });

    const provider402 = new XOfficialProvider({
      bearerToken: MOCK_BEARER,
      fetchFn: async () =>
        new Response(JSON.stringify({ detail: "Payment Required" }), { status: 402 }),
    });

    await expect(provider402.searchPosts("seo")).rejects.toMatchObject({
      status: 402,
      code: "CREDITS_EXHAUSTED",
      retryable: false,
    });
  });

  it("extracts deleted/protected post IDs from batchLookupPosts errors[] for compliance tombstoning", async () => {
    const provider = new XOfficialProvider({
      bearerToken: MOCK_BEARER,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            data: [],
            errors: [
              {
                resource_id: "1800000000000000999",
                title: "Not Found Error",
                detail: "Could not find tweet with ids: [1800000000000000999].",
              },
            ],
          }),
          { status: 200 }
        ),
    });

    const batch = await provider.batchLookupPosts(["1800000000000000999"]);
    expect(batch.unavailablePostIds).toHaveLength(1);
    expect(batch.unavailablePostIds[0]?.externalId).toBe("1800000000000000999");
  });

  it("blocks deferred platforms with PlatformInDevelopmentError and never fabricates data", () => {
    for (const slug of ["facebook", "instagram", "tiktok", "youtube"] as const) {
      expect(() => getSocialDataProvider(slug)).toThrow(PlatformInDevelopmentError);
    }
  });

  it("builds official X OAuth 2.0 PKCE URL with least-privilege scopes and supports token exchange, refresh, and revocation", async () => {
    const authUrl = buildXOAuthAuthorizeUrl({
      clientId: "cid_123",
      redirectUri: "https://example.com/api/oauth/x/callback",
      state: "state_xyz",
      codeChallenge: "challenge_s256",
    });
    expect(authUrl).toContain("https://x.com/i/oauth2/authorize");
    expect(authUrl).toContain("code_challenge_method=S256");
    for (const scope of X_OAUTH_LEAST_PRIVILEGE_SCOPES) {
      expect(authUrl).toContain(scope);
    }
    expect(authUrl).not.toContain("tweet.write");

    const exchanged = await exchangeXOAuthCode({
      code: "auth_code",
      codeVerifier: "verifier_123",
      redirectUri: "https://example.com/api/oauth/x/callback",
      clientId: "cid_123",
      clientSecret: "csec_456",
      fetchFn: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        expect(headers.Authorization).toMatch(/^Basic /);
        return new Response(
          JSON.stringify({
            token_type: "bearer",
            expires_in: 7200,
            access_token: "acc_tok",
            refresh_token: "ref_tok_1",
            scope: "tweet.read users.read offline.access",
          }),
          { status: 200 }
        );
      },
    });
    expect(exchanged.access_token).toBe("acc_tok");

    const refreshed = await refreshXOAuthToken({
      refreshToken: "ref_tok_1",
      clientId: "cid_123",
      clientSecret: "csec_456",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            token_type: "bearer",
            expires_in: 7200,
            access_token: "acc_tok_2",
            refresh_token: "ref_tok_2",
            scope: "tweet.read users.read offline.access",
          }),
          { status: 200 }
        ),
    });
    expect(refreshed.refresh_token).toBe("ref_tok_2");

    const revoked = await revokeXOAuthToken({
      token: "acc_tok_2",
      clientId: "cid_123",
      clientSecret: "csec_456",
      fetchFn: async () => new Response(JSON.stringify({ revoked: true }), { status: 200 }),
    });
    expect(revoked).toBe(true);
  });
});
