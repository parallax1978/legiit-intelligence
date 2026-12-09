import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedPost } from "@/lib/providers/types";
import { runSingleIntelligenceAgentMission } from "@/lib/intelligence/agents";
import { runBoundedWorkerBatch } from "@/lib/jobs/worker";

const mocks = vi.hoisted(() => ({
  database: vi.fn(),
  research: vi.fn(),
  searchPosts: vi.fn(),
  assessRelevance: vi.fn(),
  ingest: vi.fn(),
  recordUsage: vi.fn(),
  completeQuery: vi.fn(),
  postSearch: vi.fn(),
  sendDigest: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: mocks.database }));
vi.mock("@/lib/config/intelligence-policy", () => ({
  getIntelligencePolicy: vi.fn(async () => ({
    maxResultsPerSearch: 8,
    maxSearchTurns: 1,
    discoveryCooldownHours: 6,
    autoTimelineAuthorsPerDiscovery: 0,
  })),
}));
vi.mock("@/lib/intelligence/engine", () => ({
  runAutonomousIntelligenceResearch: mocks.research,
  sanitizeXSearchQuery: (value: string) => value,
  filterRelevantDiscoveryPosts: mocks.assessRelevance,
}));
vi.mock("@/lib/providers/registry", () => ({
  getSocialDataProvider: () => ({ searchPosts: mocks.searchPosts }),
}));
vi.mock("@/lib/discovery/query-claim", () => ({
  claimLiveSearchQuery: vi.fn(async () => ({ queryHash: "query" })),
  completeLiveSearchQuery: mocks.completeQuery,
}));
vi.mock("@/lib/ingestion/pipeline", () => ({
  CollectionGateBlockedError: class extends Error {},
  assertCollectionAllowed: vi.fn(),
  ingestNormalizedBatch: mocks.ingest,
  recordProviderUsage: mocks.recordUsage,
  refreshTopicCounts: vi.fn(),
}));
vi.mock("@/lib/search/filters", () => ({ executePostSearch: mocks.postSearch }));
vi.mock("@/lib/email/mailer", () => ({
  sendSavedSearchDigestEmail: mocks.sendDigest,
  sendOpsAnomalyEmail: vi.fn(),
}));

const mission = {
  briefingType: "content_opportunities" as const,
  topicSlug: "seo",
  prompt: "SEO questions",
};

describe("autonomous discovery guardrails", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves existing briefings when research cannot support a new one", async () => {
    const from = vi.fn();
    mocks.database.mockReturnValue({ from });
    mocks.research.mockResolvedValue({
      verifiedSources: [],
      discoveredCreators: [],
      report: { evidenceStatus: "insufficient", keyDiscoveries: [] },
      xaiCostUsd: 0.05,
    });

    await expect(runSingleIntelligenceAgentMission(mission)).resolves.toMatchObject({
      briefingId: null,
      skipReason: "insufficient_evidence",
      costUsd: 0.05,
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("retains old briefings when inserting a grounded briefing fails", async () => {
    const verifiedSources = ["one", "two", "three"].map((authorUsername, index) => ({
      authorUsername,
      canonicalUrl: `https://x.com/${authorUsername}/status/${index}`,
      text: "Relevant source excerpt",
    }));
    mocks.research.mockResolvedValue({
      verifiedSources,
      discoveredCreators: [],
      report: {
        evidenceStatus: "grounded",
        keyDiscoveries: [{ finding: "A theme", sourceUrls: ["https://x.com/one/status/0"] }],
      },
    });
    const update = vi.fn();
    const insert = vi.fn(() => ({
      select: () => ({ maybeSingle: async () => ({ error: "Write failed" }) }),
    }));
    mocks.database.mockReturnValue({ from: () => ({ insert, update }) });

    await expect(runSingleIntelligenceAgentMission(mission)).rejects.toThrow(/could not publish/i);
    expect(insert).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });

  it("records discovery spend while sending only relevant posts and their authors to ingestion", async () => {
    const selected = {
      externalId: "relevant-post",
      authorExternalId: "relevant-author",
    } as NormalizedPost;
    const unrelated = {
      externalId: "unrelated-post",
      authorExternalId: "unrelated-author",
    } as NormalizedPost;
    const selectedAuthor = { externalId: selected.authorExternalId };
    const search = {
      posts: [selected, unrelated],
      profiles: [selectedAuthor, { externalId: unrelated.authorExternalId }],
      usage: { estimatedCostUsd: 0.04 },
    };
    mocks.searchPosts.mockResolvedValue(search);
    mocks.assessRelevance.mockResolvedValue([selected]);
    mocks.ingest.mockResolvedValue({
      uniqueNewPosts: 1,
      duplicatePostsUpdated: 0,
      discoveredAuthorExternalIds: [selected.authorExternalId],
    });
    mocks.database.mockReturnValue({
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      }),
      rpc: async () => ({
        data: [{
          id: "discovery-job",
          job_type: "discovery_search",
          payload: { query_text: "SEO reporting" },
        }],
      }),
    });

    await expect(runBoundedWorkerBatch(1)).resolves.toMatchObject({ completed: 1 });
    expect(mocks.searchPosts).toHaveBeenCalledWith(
      "SEO reporting",
      expect.objectContaining({ timeoutMs: 18_000 })
    );
    expect(mocks.recordUsage).toHaveBeenCalledWith(search.usage, expect.objectContaining({
      jobId: "discovery-job",
    }));
    expect(mocks.ingest).toHaveBeenCalledWith({
      posts: [selected],
      profiles: [selectedAuthor],
      defaultTopicId: null,
    });
    expect(mocks.completeQuery).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      postsFetched: 2,
      uniqueIngested: 1,
      costUsd: 0.04,
      cooldownHours: 6,
    });
  });

  it("sends due digests with recent matches to the confirmed Auth email", async () => {
    vi.setSystemTime(new Date("2026-12-09T14:00:00.000Z"));
    const posts = [{ id: "matching-post" }];
    mocks.postSearch.mockResolvedValue({ items: posts });
    mocks.sendDigest.mockResolvedValue({ sent: true });
    const response = {
      data: [
        {
          id: "unconfirmed-search",
          user_id: "unconfirmed-user",
          name: "Another search",
          query_text: "SEO",
          alert_frequency: "weekly",
          last_alerted_at: null,
        },
        {
          id: "confirmed-search",
          user_id: "confirmed-user",
          name: "SEO research",
          query_text: "SEO",
          alert_frequency: "daily",
          last_alerted_at: "2026-12-08T14:00:00.000Z",
        },
      ],
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: async () => response,
      maybeSingle: async () => ({ data: null }),
      update: vi.fn().mockReturnThis(),
      insert: async () => ({ error: null }),
    };
    mocks.database.mockReturnValue({
      from: () => query,
      rpc: async () => ({ data: [{ id: "alert-job", job_type: "alert_dispatch" }] }),
      auth: { admin: { getUserById: async (user: string) => ({
        data: { user: {
          email: `${user}@example.test`,
          email_confirmed_at: user === "confirmed-user" ? "2026-01-01" : null,
        } },
      }) } },
    });

    await expect(runBoundedWorkerBatch(1)).resolves.toMatchObject({ completed: 1 });
    expect(query.or).toHaveBeenCalledWith(expect.stringContaining("alert_frequency.eq.weekly"));
    expect(mocks.postSearch).toHaveBeenCalledWith(expect.objectContaining({
      dateFrom: "2026-12-08T14:00:00.000Z",
    }));
    expect(mocks.sendDigest).toHaveBeenCalledExactlyOnceWith({
      to: "confirmed-user@example.test",
      searchName: "SEO research",
      posts,
      idempotencyKey: "saved-search-digest/confirmed-search/2026-12-09",
    });
  });
});
