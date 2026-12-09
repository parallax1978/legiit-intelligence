import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PerformanceQualification, QualifiedPerformanceSource } from "@/lib/intelligence/types";
import type { NormalizedPost } from "@/lib/providers/types";
import { getActiveHomepageBriefings, runAutonomousAgentCycle, runSingleIntelligenceAgentMission } from "@/lib/intelligence/agents";
import { runBoundedWorkerBatch } from "@/lib/jobs/worker";

const mocks = vi.hoisted(() => ({
  database: vi.fn(),
  archive: vi.fn(),
  research: vi.fn(),
  searchPosts: vi.fn(),
  assessRelevance: vi.fn(),
  qualifyPerformance: vi.fn(),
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
vi.mock("@/lib/intelligence/qualified-archive", () => ({
  loadRecentlyQualifiedArchive: mocks.archive,
}));
vi.mock("@/lib/intelligence/performance", () => ({ qualifyExceptionalPerformance: mocks.qualifyPerformance }));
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

function briefingSources(): QualifiedPerformanceSource[] {
  return ["one", "two", "three"].map((authorUsername, index) => {
    const externalId = String(10000 + index);
    const canonicalUrl = `https://x.com/${authorUsername}/status/${externalId}`;
    const metricsObservedAt = new Date().toISOString();
    return {
      externalId,
      authorUsername,
      canonicalUrl,
      text: "Relevant source excerpt",
      citationUrl: canonicalUrl,
      metricsObservedAt,
      likes: 600,
      reposts: null,
      impressions: 12_000,
      replies: null,
      quotes: null,
      bookmarks: null,
      engagementTotal: 600,
      outlierScore: null,
      authorBio: null,
      authorDisplayName: null,
      authorFollowersCount: 5_000,
      contentFormat: "text",
      postType: "original",
      publishedAt: new Date(Date.now() - 86_400_000).toISOString(),
      origin: "live_x_search",
      queryOrigin: "seo",
      relevanceLevel: "central",
      relevanceScore: 95,
      satisfiesObjective: true,
      relevanceReason: "Addresses SEO.",
      performanceQualification: {
        version: 1,
        authorUsername,
        authorVerification: "named_citation",
        postId: externalId,
        method: "absolute_threshold",
        observedAt: metricsObservedAt,
        metric: "likes",
        value: 600,
        floor: 500,
        followers: 5_000,
      },
    };
  });
}

function activePostsQuery(
  sources: Array<Pick<QualifiedPerformanceSource, "canonicalUrl" | "externalId"> & {
    protected?: boolean;
    tombstoned?: boolean;
  }>,
) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn(async () => ({
      data: sources.map((source) => ({
        external_id: source.externalId,
        canonical_url: source.canonicalUrl,
        deletion_state: source.tombstoned ? "tombstoned" : "active",
        profiles: { deletion_state: "active", is_protected: source.protected ?? false },
      })),
    })),
  };
}

describe("autonomous discovery guardrails", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.archive.mockResolvedValue([]);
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

  it("publishes and reads one cited content spotlight without carrying broader claims", async () => {
    const source = briefingSources()[0]!;
    const idea = {
      proposedTopic: "Show one SEO experiment",
      suggestedHook: "Here’s a ranking experiment you can repeat.",
      recommendedFormat: "Annotated walkthrough",
      supportingSourceUrls: [source.canonicalUrl],
    };
    mocks.research.mockResolvedValue({
      verifiedSources: [source],
      discoveredCreators: [],
      report: {
        evidenceStatus: "grounded",
        headline: "A trend the evidence cannot establish",
        keyDiscoveries: [{ finding: "Unsupported recurring pattern", sourceUrls: [source.canonicalUrl] }],
        contentOpportunities: [idea],
      },
    });
    const insert = vi.fn().mockReturnValue({
      select: () => ({ maybeSingle: async () => ({ data: { id: "spotlight" } }) }),
    });
    const retire = {
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
    };
    mocks.database.mockReturnValue({
      from: (table: string) => table === "posts"
        ? activePostsQuery([source])
        : { insert, update: () => retire },
    });

    await expect(runSingleIntelligenceAgentMission(mission)).resolves.toMatchObject({ briefingId: "spotlight" });
    expect(retire.eq).toHaveBeenCalledWith("structured_findings->>evidenceMode", "single_example");
    const saved = insert.mock.calls[0]![0] as Record<string, unknown>;
    expect(saved).toMatchObject({
      executive_summary: idea.proposedTopic,
      title: idea.proposedTopic,
      structured_findings: { evidenceMode: "single_example", contentOpportunities: [idea] },
      supporting_sources: [{ canonicalUrl: source.canonicalUrl, performanceQualification: source.performanceQualification }],
    });
    expect(saved.structured_findings).not.toHaveProperty("keyDiscoveries");

    const details = saved.structured_findings as Record<string, unknown>;
    let rows: Record<string, unknown>[] = [{ ...saved, id: "spotlight" }];
    const read = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: rows })),
    };
    mocks.database.mockReturnValue({
      from: (table: string) => table === "posts" ? activePostsQuery([source]) : read,
    });

    await expect(getActiveHomepageBriefings()).resolves.toMatchObject([{ id: "spotlight" }]);
    rows = [{ ...saved, id: "legacy", structured_findings: { ...details, evidenceMode: null } }];
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
    rows = [{ ...saved, id: "forged-trend", briefing_type: "trending_now" }];
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
    rows = [{
      ...saved,
      id: "bad-citation",
      structured_findings: {
        ...details,
        contentOpportunities: [{ ...idea, supportingSourceUrls: ["https://x.com/other/status/50123"] }],
      },
    }];
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
  });

  it.each(["trending_now", "controversial_discussions"] as const)(
    "does not publish a %s briefing from one example", async (briefingType) => {
      const source = briefingSources()[0]!;
      const from = vi.fn();
      mocks.database.mockReturnValue({ from });
      mocks.research.mockResolvedValue({
        verifiedSources: [source],
        discoveredCreators: [],
        report: {
          evidenceStatus: "grounded",
          keyDiscoveries: [{ finding: "Broad claim", sourceUrls: [source.canonicalUrl] }],
        },
      });

      await expect(runSingleIntelligenceAgentMission({ ...mission, briefingType })).resolves.toMatchObject({
        briefingId: null,
        skipReason: "insufficient_evidence",
      });
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("prioritizes a missing publishable briefing even when a legacy briefing is fresh", async () => {
    vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
    const legacy = {
      id: "legacy",
      briefing_type: "content_opportunities",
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
      maybeSingle: vi.fn(async () => ({ data: { key: "briefing_runtime_state_performance_v5" } })),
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
      executedMission: "content_opportunities",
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
      performanceVersion: 1,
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

  it("serves only qualified cards and hides findings with known unavailable sources or comparators", async () => {
    const [lead, ...others] = briefingSources() as [QualifiedPerformanceSource, ...QualifiedPerformanceSource[]];
    const comparator = "https://x.com/i/web/status/70001";
    const baseline: PerformanceQualification = {
      ...lead.performanceQualification,
      method: "creator_baseline",
      floor: 100,
      comparator: {
        median: 100,
        multiple: 6,
        sampleSize: 3,
        minAgeHours: 24,
        maxAgeHours: 35,
        sourceUrls: [comparator, "https://x.com/one/status/70002", "https://x.com/one/status/70003"],
      },
    };
    const sources = [{ ...lead, performanceQualification: baseline }, ...others];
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
    let indexRows: Parameters<typeof activePostsQuery>[0] = sources;
    mocks.database.mockReturnValue({
      from: (table: string) => table === "posts" ? activePostsQuery(indexRows) : briefings,
    });

    await expect(getActiveHomepageBriefings()).resolves.toMatchObject([{ id: "grounded" }]);
    expect(mocks.archive).not.toHaveBeenCalled();
    indexRows = [...sources, {
      canonicalUrl: "https://x.com/one/status/70001",
      externalId: "70001",
      protected: true,
    }];
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
    indexRows = sources.slice(0, 2);
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
    indexRows = sources;
    rows[0]!.supporting_sources = sources.map(({ performanceQualification, ...source }) => ({
      ...source,
      performanceQualification: { ...performanceQualification, value: 0 },
    }));
    await expect(getActiveHomepageBriefings()).resolves.toEqual([]);
  });

  it("shows up to three distinct source excerpts only when scheduled briefings are unavailable", async () => {
    vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
    const [lead, second, third] = briefingSources();
    const text = "A concrete example of what the author tested. ".repeat(10).trim();
    const examples = [
      { ...lead!, text },
      { ...lead!, externalId: "12345" },
      second!,
      third!,
      { ...third!, externalId: "12346", authorUsername: "anothercreator" },
    ];
    mocks.archive.mockResolvedValue(examples.map((candidate) => ({
      candidate, proof: candidate.performanceQualification,
    })));
    const emptyBriefings = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: [] })),
    };
    mocks.database.mockReturnValue({ from: () => emptyBriefings });

    const rows = await getActiveHomepageBriefings();
    expect(mocks.archive).toHaveBeenCalledWith({
      global: true,
      windowStart: "2026-11-18T15:00:00.000Z",
      now: Date.now(),
    });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      briefing_type: "recurring_hooks",
      title: "A concrete example of what the author tested.",
      generated_at: lead!.performanceQualification.observedAt,
      structured_findings: { evidenceMode: "indexed_standout", performanceVersion: 1 },
      supporting_sources: [{ canonicalUrl: lead!.canonicalUrl, performanceQualification: lead!.performanceQualification }],
    });
    const excerpt = rows[0]!.executive_summary;
    expect(text.startsWith(excerpt)).toBe(true);
    expect(text[excerpt.length]).toBe(" ");
    expect(excerpt.length).toBeLessThanOrEqual(220);
    expect(rows.map((row) => row.supporting_sources[0]!.authorUsername)).toEqual(["one", "two", "three"]);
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

  it("seeks smaller creators in exploration and archives only posts that pass relevance and performance", async () => {
    const selected = {
      externalId: "relevant-post",
      authorExternalId: "relevant-author",
      provenance: { provider: "xai_grok" },
    } as NormalizedPost;
    const ordinary = { externalId: "ordinary-post", authorExternalId: "ordinary-author" } as NormalizedPost;
    const unrelated = {
      externalId: "unrelated-post",
      authorExternalId: "unrelated-author",
    } as NormalizedPost;
    const selectedAuthor = { externalId: selected.authorExternalId };
    const search = {
      posts: [selected, ordinary, unrelated],
      profiles: [selectedAuthor, { externalId: ordinary.authorExternalId }, { externalId: unrelated.authorExternalId }],
      usage: { estimatedCostUsd: 0.04 },
    };
    mocks.searchPosts.mockResolvedValue(search);
    mocks.assessRelevance.mockResolvedValue([selected, ordinary]);
    const proof = briefingSources()[0]!.performanceQualification;
    mocks.qualifyPerformance.mockResolvedValue({
      qualified: [{ externalId: selected.externalId, performanceQualification: proof }],
      unqualifiedCount: 1,
      usage: [{ estimatedCostUsd: 0.02 }],
    });
    mocks.ingest.mockResolvedValue({
      uniqueNewPosts: 1,
      duplicatePostsUpdated: 0,
      discoveredAuthorExternalIds: [selected.authorExternalId],
    });
    mocks.database.mockReturnValue({
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: table === "discovery_queries" ? { status: "active", query_variant_type: "exploration" } : null,
        }) }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      }),
      rpc: async () => ({
        data: [{
          id: "discovery-job",
          job_type: "discovery_search",
          payload: { query_text: "SEO reporting", discovery_query_id: "explore-seo" },
        }],
      }),
    });

    await expect(runBoundedWorkerBatch(1)).resolves.toMatchObject({ completed: 1 });
    expect(mocks.searchPosts).toHaveBeenCalledWith(
      "SEO reporting",
      expect.objectContaining({ timeoutMs: 18_000, performanceGoal: "smaller_creators" })
    );
    expect(mocks.qualifyPerformance).toHaveBeenCalledWith(
      [selected, ordinary],
      expect.objectContaining({ audience: "smaller" }),
    );
    expect(mocks.recordUsage).toHaveBeenCalledWith(search.usage, expect.objectContaining({
      jobId: "discovery-job",
    }));
    expect(mocks.ingest).toHaveBeenCalledWith({
      posts: [{ ...selected, provenance: { ...selected.provenance, performanceQualification: proof } }],
      profiles: [selectedAuthor],
      defaultTopicId: null,
    });
    expect(mocks.completeQuery).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      postsFetched: 3,
      uniqueIngested: 1,
      costUsd: 0.06,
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
