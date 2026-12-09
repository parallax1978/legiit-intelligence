import { XaiGrokProvider } from "../src/lib/providers/xai-grok/client";
import { XOfficialProvider } from "../src/lib/providers/x-official/client";

/**
 * Bounded live smoke test supporting xAI Grok (x_search) or Official X API v2.
 */
async function main() {
  const providerName = process.env.SOCIAL_DATA_PROVIDER ?? "xai_grok";
  const enabled = (process.env.COLLECTION_ENABLED ?? "false").toLowerCase() === "true";

  if (!enabled) {
    console.error("BLOCKED: COLLECTION_ENABLED must be true to execute live calls.");
    process.exit(1);
  }

  const xaiKey =
    process.env.XAI_API_KEY ||
    (process.env.X_BEARER_TOKEN?.startsWith("xai-") ? process.env.X_BEARER_TOKEN : "");
  const provider =
    providerName === "xai_grok"
      ? new XaiGrokProvider({ apiKey: xaiKey, model: process.env.XAI_MODEL })
      : new XOfficialProvider({ bearerToken: process.env.X_BEARER_TOKEN ?? "" });

  const testQuery =
    providerName === "xai_grok"
      ? "SEO content marketing case study"
      : '("content marketing" OR "SEO") -is:retweet lang:en';

  const page1 = await provider.searchPosts(testQuery, { maxResults: 10 });
  console.log(
    JSON.stringify(
      {
        provider: provider.providerKey,
        returnedUsableEnglish: page1.posts.length,
        profilesDiscovered: page1.profiles.length,
        latencyMs: page1.usage.latencyMs,
        estimatedCostUsd: page1.usage.estimatedCostUsd,
        missingImpressions: page1.posts.filter((p) => p.metrics.impressions === null).length,
        sampleCanonicalUrls: page1.posts.slice(0, 3).map((p) => p.canonicalUrl),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
