import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedPost } from "@/lib/providers/types";
import { getActiveHomepageBriefings, runAutonomousAgentCycle, runSingleIntelligenceAgentMission } from "@/lib/intelligence/agents";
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
    agentRefreshHours: 3,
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

function briefingSources() {
  return ["one", "two", "three"].map((authorUsername, index) => ({
    authorUsername,
    canonicalUrl: `https://x.com/${authorUsername}/status/${index + 1}`,
    text: "Relevant source excerpt",
  }));
}

function activePostsQuery(sources: ReturnType<typeof briefingSources>) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn(async () => ({
      data: sources.map((source) => ({ canonical_url: source.canonicalUrl })),
    })),
  };
}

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
    const verifiedSources = briefingSources();
    mocks.research.mockResolvedValue({
      verifiedSources,
      discoveredCreators: [],
      report: {
        evidenceStatus: "grounded",
        keyDiscoveries: [{ finding: "A theme", sourceUrls: verifiedSources.map((source) => source.canonicalUrl) }],
      },
    });
    const update = vi.fn();
    const insert = vi.fn(() => ({
      select: () => ({ maybeSingle: async () => ({ error: "Write failed" }) }),
    }));
    mocks.database.mockReturnValue({
      from: (table: string) => table === "posts" ? activePostsQuery(verifiedSources) : { insert, update },
    });

    await expect(runSingleIntelligenceAgentMission(mission)).rejects.toThrow(/could not publish/i);
    expect(insert).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });

  it("prioritizes a missing publishable briefing even when a legacy briefing is fresh", async () => {
    vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
    const legacy = {
      id: "legacy",
      briefing_type: "trending_now",
      generated_at: "2026-12-09T14:59:00.000Z",
      structured_findings: { evidenceStatus: null },
    };
    const briefings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({
        data: briefings.eq.mock.calls.some(([key, value]) =>
          key === "structured_findings->>evidenceStatus" && value === "grounded"
        ) ? [] : [legacy],
      })),
    };
    const settings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({ data: { key: "briefing_runtime_state" } })),
    };
    const from = vi.fn((table: string) => {
      if (table === "intelligence_briefings") return briefings;
      if (table === "system_settings") return settings;
      return { insert: vi.fn() };
    });
    mocks.database.mockReturnValue({ from });
    mocks.research.mockResolvedValue({
      report: { evidenceStatus: "insufficient", keyDiscoveries: [] },
      verifiedSources: [],
      discoveredCreators: [],
      xaiCostUsd: 0,
    });

    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
    await expect(runAutonomousAgentCycle()).resolves.toMatchObject({
      executedMission: "trending_now",
      skipReason: "insufficient_evidence",
    });
    expect(settings.upsert).toHaveBeenCalledOnce();
    expect(mocks.research).toHaveBeenCalledOnce();
  });

  it("starts a second missing slot promptly but keeps retry attempts on the regular cadence", async () => {
    vi.setSystemTime(new Date("2026-12-09T15:05:00.000Z"));
    const firstAttemptAt = Date.parse("2026-12-09T15:00:00.000Z");
    const runtime = {
      claimId: "previous",
      lastAttemptAt: firstAttemptAt,
      attemptedByType: { trending_now: firstAttemptAt } as Record<string, number>,
    };
    const briefings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: [] })),
    };
    const settings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({ data: { value: runtime } })),
    };
    mocks.database.mockReturnValue({
      from: (table: string) => {
        if (table === "intelligence_briefings") return briefings;
        if (table === "system_settings") return settings;
        return { insert: vi.fn() };
      },
    });
    mocks.research.mockResolvedValue({
      report: { evidenceStatus: "insufficient", keyDiscoveries: [] },
      verifiedSources: [],
      discoveredCreators: [],
      xaiCostUsd: 0,
    });

    await expect(runAutonomousAgentCycle()).resolves.toMatchObject({
      executedMission: "content_opportunities",
      skipReason: "insufficient_evidence",
    });

    runtime.attemptedByType.content_opportunities = Date.now();
    runtime.attemptedByType.controversial_discussions = Date.now();
    runtime.lastAttemptAt = Date.now();
    vi.setSystemTime(new Date("2026-12-09T15:10:00.000Z"));
    await expect(runAutonomousAgentCycle()).resolves.toMatchObject({
      skippedFresh: true,
      costUsd: 0,
    });
    expect(mocks.research).toHaveBeenCalledOnce();
  });

  it("serves a grounded summary with convergence, and hides the summary after a source is removed", async () => {
    const sources = briefingSources();
    const rows = [{
      id: "grounded",
      briefing_type: "trending_now",
      title: "A grounded briefing",
      executive_summary: "A recurring observation",
      structured_findings: {
        evidenceStatus: "grounded",
        keyDiscoveries: [{ finding: "A recurring observation", sourceUrls: sources.map((source) => source.canonicalUrl) }],
      },
      supporting_sources: sources,
    }];
    const briefings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: rows })),
    };
    let activeSources = sources;
    mocks.database.mockReturnValue({
      from: (table: string) => table === "posts" ? activePostsQuery(activeSources) : briefings,
    });

    await expect(getActiveHomepageBriefings()).resolves.toMatchObject([{ id: "grounded" }]);
    activeSources = sources.slice(0, 2);
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
  });

  it("keeps the prior briefing when cited posts are no longer active", async () => {
    const sources = briefingSources();
    mocks.research.mockResolvedValue({
      verifiedSources: sources,
      discoveredCreators: [],
      report: {
        evidenceStatus: "grounded",
        keyDiscoveries: [{ finding: "A cited pattern", sourceUrls: sources.map((source) => source.canonicalUrl) }],
      },
    });
    const from = vi.fn(() => activePostsQuery(sources.slice(0, 2)));
    mocks.database.mockReturnValue({ from });

    await expect(runSingleIntelligenceAgentMission(mission)).resolves.toMatchObject({
      briefingId: null,
      skipReason: "sources_not_indexed",
    });
    expect(from).toHaveBeenCalledExactlyOnceWith("posts");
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
