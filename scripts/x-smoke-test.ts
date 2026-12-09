import { XOfficialProvider } from "../src/lib/providers/x-official/client";

/**
 * Gate 1 Bounded Official X API v2 Smoke Test
 * Requires owner-supplied X_BEARER_TOKEN and explicit COLLECTION_ENABLED=true.
 * Measures unique usable records, missing metrics %, pagination behavior, latency, rate-limit headers, and estimated cost.
 */
async function main() {
  const bearer = process.env.X_BEARER_TOKEN ?? "";
  const enabled = (process.env.COLLECTION_ENABLED ?? "false").toLowerCase() === "true";

  if (!bearer) {
    console.error("BLOCKED: X_BEARER_TOKEN is missing. Provide official X API v2 bearer token.");
    process.exit(1);
  }
  if (!enabled) {
    console.error(
      "BLOCKED: COLLECTION_ENABLED is not true. Confirm X Developer Agreement rights and set COLLECTION_ENABLED=true before running live calls."
    );
    process.exit(1);
  }

  const provider = new XOfficialProvider({ bearerToken: bearer });
  const testQuery = '("content marketing" OR "SEO") -is:retweet lang:en';

  console.log("Running bounded official X API v2 smoke test (max 2 pages, 10 results/page)...");
  const page1 = await provider.searchPosts(testQuery, { maxResults: 10 });
  const allPosts = [...page1.posts];
  let totalLatencyMs = page1.usage.latencyMs;
  let totalCostUsd = page1.usage.estimatedCostUsd;
  let pagesFetched = 1;

  if (page1.nextToken) {
    const page2 = await provider.searchPosts(testQuery, {
      maxResults: 10,
      nextToken: page1.nextToken,
    });
    allPosts.push(...page2.posts);
    totalLatencyMs += page2.usage.latencyMs;
    totalCostUsd += page2.usage.estimatedCostUsd;
    pagesFetched += 1;
  }

  const uniqueIds = new Set(allPosts.map((p) => p.externalId));
  const missingImpressions = allPosts.filter((p) => p.metrics.impressions === null).length;
  const missingBookmarks = allPosts.filter((p) => p.metrics.bookmarks === null).length;
  const usageReport = await provider.getActualUsage();

  console.log(
    JSON.stringify(
      {
        provider: "x_official",
        endpoint: "/2/tweets/search/recent",
        pagesFetched,
        totalReturnedUsableEnglish: allPosts.length,
        uniqueUsableIds: uniqueIds.size,
        paginationNextTokenPresent: Boolean(page1.nextToken),
        missingImpressionsCount: missingImpressions,
        missingBookmarksCount: missingBookmarks,
        avgLatencyMs: Math.round(totalLatencyMs / pagesFetched),
        estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
        rateLimit: page1.usage.rateLimit,
        actualUsageEndpointAvailable: usageReport.available,
        creditBalanceUsd: usageReport.creditBalanceUsd,
        sampleCanonicalUrls: allPosts.slice(0, 3).map((p) => p.canonicalUrl),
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
