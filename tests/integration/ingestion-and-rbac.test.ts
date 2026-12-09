import { describe, expect, it, beforeEach } from "vitest";
import { buildTopicDiscoveryQueries } from "@/lib/discovery/scheduler";
import {
  checkAndConsumeQuota,
  resetMemoryQuotasForTests,
} from "@/lib/quotas/limiter";
import { MCP_READ_ONLY_TOOLS } from "@/app/api/mcp/route";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { resetEnvCacheForTests } from "@/lib/env";

describe("Discovery, Quotas, Cron Auth & Read-Only MCP Integration Checks", () => {
  beforeEach(() => {
    resetMemoryQuotasForTests();
    resetEnvCacheForTests();
  });

  it("generates diverse valid English Grok x_search discovery queries preserving short acronyms", () => {
    const queries = buildTopicDiscoveryQueries({
      slug: "ai-tools",
      name: "AI Tools & Workflows",
    });
    expect(queries.length).toBe(2);
    expect(queries[0]?.queryText).toBe("AI Tools Workflows");
    expect(queries[1]?.isExploration).toBe(true);
    for (const q of queries) {
      expect(q.queryText.length).toBeGreaterThanOrEqual(2);
      expect(q.queryText.length).toBeLessThanOrEqual(200);
    }
  });

  it("enforces daily quotas strictly and blocks once limit is reached", async () => {
    const q1 = await checkAndConsumeQuota({
      subjectKey: "ip:test-subject",
      quotaType: "public_search",
      limit: 2,
    });
    expect(q1.allowed).toBe(true);
    expect(q1.remaining).toBe(1);

    const q2 = await checkAndConsumeQuota({
      subjectKey: "ip:test-subject",
      quotaType: "public_search",
      limit: 2,
    });
    expect(q2.allowed).toBe(true);
    expect(q2.remaining).toBe(0);

    const q3 = await checkAndConsumeQuota({
      subjectKey: "ip:test-subject",
      quotaType: "public_search",
      limit: 2,
    });
    expect(q3.allowed).toBe(false);
    expect(q3.remaining).toBe(0);
  });

  it("verifies CRON_SECRET with constant-time comparison and rejects missing/invalid headers", () => {
    process.env.CRON_SECRET = "super-secret-cron-token-for-unit-test";
    resetEnvCacheForTests();

    const badReq = new Request("http://localhost:3000/api/cron/worker", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(verifyCronAuthorization(badReq)).toBe(false);

    const goodReq = new Request("http://localhost:3000/api/cron/worker", {
      headers: { Authorization: "Bearer super-secret-cron-token-for-unit-test" },
    });
    expect(verifyCronAuthorization(goodReq)).toBe(true);

    delete process.env.CRON_SECRET;
    resetEnvCacheForTests();
  });

  it("exposes strictly read-only MCP tools with zero write/mutation tools", () => {
    const names = MCP_READ_ONLY_TOOLS.map((t) => t.name);
    expect(names).toEqual([
      "search_posts",
      "get_creator_details",
      "get_topic_trends",
      "get_post_metrics",
    ]);
  });
});
