import { describe, expect, it, vi } from "vitest";
import type { PerformanceQualification } from "@/lib/intelligence/types";

const mocks = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    textSearch: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(),
  };
  return { query, from: vi.fn(() => query) };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleClient: () => ({ from: mocks.from }),
}));

import { loadRecentlyQualifiedArchive } from "@/lib/intelligence/qualified-archive";

const now = Date.parse("2026-08-10T20:00:00Z");
const windowStart = "2026-08-03T00:00:00Z";
const validId = "2080282274371448832";

function postRow(
  externalId = validId,
  observedAt = "2026-08-10T19:30:00Z",
) {
  const canonicalUrl = `https://x.com/smallcreator/status/${externalId}`;
  const performanceQualification: Extract<PerformanceQualification, { method: "absolute_threshold" }> = {
    version: 1,
    postId: externalId,
    method: "absolute_threshold",
    metric: "views",
    value: 10_400,
    floor: 10_000,
    observedAt,
    authorUsername: "smallcreator",
    authorVerification: "named_citation",
    followers: 850,
    followerObservation: { method: "native_profile_lookup", observedAt },
  };
  return {
    external_id: externalId,
    canonical_url: canonicalUrl,
    text: "The original indie game announcement.",
    published_at: "2026-08-09T18:00:00Z",
    content_format: "video",
    post_type: "original",
    language: "en",
    deletion_state: "active",
    latest_impressions: 10_400,
    latest_likes: 220,
    latest_metrics_observed_at: observedAt,
    provenance: { provider: "xai_grok", citationUrl: canonicalUrl, performanceQualification },
    profiles: { username: "smallcreator", deletion_state: "active", is_protected: false },
    platforms: { slug: "x" },
  };
}

describe("recent exceptional archive", () => {
  it("reuses only recent public X evidence whose proof still matches the indexed post", async () => {
    const valid = postRow();
    const protectedPost = postRow("2080282274371448833");
    const changedSnapshot = postRow("2080282274371448834");
    const noProof = postRow("2080282274371448835");
    const stale = postRow("2080282274371448836", "2026-08-10T17:59:59Z");
    mocks.query.limit.mockResolvedValueOnce({
      data: [
        valid,
        { ...protectedPost, profiles: { ...protectedPost.profiles, is_protected: true } },
        { ...changedSnapshot, latest_impressions: 78 },
        { ...noProof, provenance: { provider: "xai_grok", citationUrl: noProof.canonical_url } },
        stale,
      ],
      error: null,
    });

    const result = await loadRecentlyQualifiedArchive({ keywords: ["indie game"], windowStart, now });
    expect(mocks.query.eq).toHaveBeenCalledWith("platforms.slug", "x");
    expect(mocks.query.gte).toHaveBeenCalledWith("latest_metrics_observed_at", "2026-08-10T18:00:00.000Z");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      candidate: { externalId: validId, origin: "database_reused", impressions: 10_400, authorFollowersCount: 850 },
      proof: { method: "absolute_threshold", value: 10_400 },
    });
  });

  it("can read the public archive without a topic within the bounded global observation window", async () => {
    mocks.query.textSearch.mockClear();
    const valid = postRow(validId, "2026-08-10T00:00:00Z");
    const stale = postRow("2080282274371448833", "2026-08-09T19:00:00Z");
    const tooOld = {
      ...postRow("2080282274371448834"),
      published_at: "2026-07-20T19:00:00Z",
    };
    mocks.query.limit.mockResolvedValueOnce({ data: [valid, stale, tooOld], error: null });

    const result = await loadRecentlyQualifiedArchive({
      global: true,
      windowStart: "2026-07-20T20:00:00Z",
      now,
    });

    expect(mocks.query.textSearch).not.toHaveBeenCalled();
    expect(mocks.query.gte).toHaveBeenCalledWith("published_at", "2026-07-20T20:00:00Z");
    expect(mocks.query.gte).toHaveBeenCalledWith("latest_metrics_observed_at", "2026-08-09T20:00:00.000Z");
    expect(result.map(({ candidate }) => candidate.externalId)).toEqual([validId]);
  });

  it("excludes IDs already considered live", async () => {
    mocks.query.limit.mockResolvedValueOnce({ data: [postRow()], error: null });
    expect(await loadRecentlyQualifiedArchive({
      keywords: ["indie game"],
      windowStart,
      excludeIds: new Set([validId]),
      now,
    })).toEqual([]);
  });
});
