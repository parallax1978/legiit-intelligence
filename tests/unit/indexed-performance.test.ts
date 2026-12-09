import { describe, expect, it, vi } from "vitest";
import type { PerformanceQualification } from "@/lib/intelligence/types";

const mocks = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(),
  };
  return {
    query,
    db: {
      from: vi.fn((table) => table === "posts" ? query : {
        select: () => ({ in: async () => ({ data: [] }) }),
      }),
      rpc: vi.fn(async () => ({ data: [{ active_posts: 3 }] })),
    },
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleClient: () => mocks.db,
  createServerSupabaseClient: async () => mocks.db,
}));

import { executePostSearch } from "@/lib/search/filters";

const id = "2080282274371448832";
const timestamp = "2026-08-10T18:00:00Z";
const url = `https://x.com/smallcreator/status/${id}`;
const proof: PerformanceQualification = {
  version: 1,
  method: "creator_baseline",
  metric: "views",
  value: 2400,
  floor: 1000,
  postId: id,
  observedAt: timestamp,
  authorUsername: "smallcreator",
  authorVerification: "named_citation",
  followers: 500,
  comparator: {
    median: 400,
    multiple: 6,
    sampleSize: 3,
    sourceUrls: ["2080282274371448822", "2080282274371448812", "2080282274371448802"]
      .map((postId) => `https://x.com/smallcreator/status/${postId}`),
    minAgeHours: 40,
    maxAgeHours: 48,
  },
};

const row = {
  id,
  external_id: id,
  canonical_url: url,
  latest_metrics_observed_at: "2026-08-10T18:00:00.000+00:00",
  latest_impressions: 2400,
  profiles: [{ username: "smallcreator" }],
  scores: [{ outlier_score: 42, outlier_metric_basis: "views" }],
  provenance: { citationUrl: url, performanceQualification: proof },
};
const lowViews = { ...row, id: "low-views", latest_impressions: 78 };
const missingProof = { ...row, id: "no-performance-proof", provenance: { citationUrl: url } };

describe("public indexed performance search", () => {
  it("rejects stale or missing qualification in standout results even when legacy scores are high", async () => {
    mocks.query.limit.mockResolvedValueOnce({ data: [row, lowViews, missingProof], count: 3 });
    const result = await executePostSearch({ sortBy: "outlier_desc" });
    expect(mocks.query.eq).toHaveBeenCalledWith("provenance->performanceQualification->>version", "1");
    expect(result.items.map((item) => item.id)).toEqual([id]);
    expect(result.items[0]?.score?.outlier_score).toBe(6);
    expect(result.totalMatchedEstimate).toBe(1);
  });

  it("keeps ordinary indexed records visible without exposing legacy outlier estimates as proof", async () => {
    mocks.query.limit.mockResolvedValueOnce({ data: [lowViews, missingProof], count: 2 });
    const result = await executePostSearch({ sortBy: "recent_desc" });
    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.performanceQualification)).toEqual([null, null]);
    expect(result.items.map((item) => item.score?.outlier_score)).toEqual([null, null]);
  });
});
