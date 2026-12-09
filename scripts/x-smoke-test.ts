import { XaiGrokProvider } from "../src/lib/providers/xai-grok/client";

/**
 * Bounded live smoke test for xAI Grok Responses API (`POST https://api.x.ai/v1/responses`)
 * with native `x_search` (`x_keyword_search`, `x_semantic_search`, `x_user_search`, `x_thread_fetch`).
 */
async function main() {
  const enabled = (process.env.COLLECTION_ENABLED ?? "false").toLowerCase() === "true";

  if (!enabled) {
    console.error("BLOCKED: COLLECTION_ENABLED must be true to execute live calls.");
    process.exit(1);
  }

  const xaiKey =
    process.env.XAI_API_KEY ||
    (process.env.X_BEARER_TOKEN?.startsWith("xai-") ? process.env.X_BEARER_TOKEN : "");
  const provider = new XaiGrokProvider({
    apiKey: xaiKey,
    model: process.env.XAI_MODEL,
  });

  const page1 = await provider.searchPosts("SEO content marketing case study", {
    maxResults: 6,
  });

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
