import { describe, expect, it } from "vitest";
import {
  groundCitedFindings,
  hasEnoughEvidence,
  isCitedResearchSource,
  isWithinResearchWindow,
  researchRetrievalTimeoutMs,
  researchWindowHours,
  summarizeObservedMetrics,
} from "@/lib/intelligence/evidence";
import type { RelevanceEvaluatedPost } from "@/lib/intelligence/types";

function source(externalId: string, authorUsername: string): RelevanceEvaluatedPost {
  const canonicalUrl = `https://x.com/${authorUsername}/status/${externalId}`;
  return {
    externalId,
    authorUsername,
    authorDisplayName: null,
    authorBio: null,
    authorFollowersCount: null,
    text: "An excerpt that is relevant to the research question.",
    publishedAt: "2026-11-08T09:00:00.000Z",
    canonicalUrl,
    citationUrl: canonicalUrl,
    contentFormat: "text",
    postType: "original",
    impressions: null,
    likes: null,
    replies: null,
    reposts: null,
    quotes: null,
    bookmarks: null,
    engagementTotal: null,
    outlierScore: null,
    origin: "live_x_search",
    queryOrigin: "research question",
    relevanceLevel: "central",
    relevanceScore: 90,
    satisfiesObjective: true,
    relevanceReason: "Directly addresses the question.",
  };
}

describe("research evidence", () => {
  const first = source("100000", "writer");
  const second = source("200000", "other");
  const third = source("300000", "writer");

  it("rejects uncertified historical rows, mismatched IDs and non-X citations", () => {
    expect(isCitedResearchSource(first)).toBe(true);
    expect(isCitedResearchSource({ ...first, citationUrl: undefined })).toBe(false);
    expect(isCitedResearchSource({ ...first, externalId: "200000" })).toBe(false);
    const externalUrl = "https://example.com/writer/status/100000";
    expect(isCitedResearchSource({ ...first, canonicalUrl: externalUrl, citationUrl: externalUrl })).toBe(false);
  });

  it("keeps recurring claims only when cited posts represent independent authors", () => {
    const sources = new Map([first, second, third].map((post) => [post.canonicalUrl, post]));
    const findings = [
      { finding: "Unsupported claim", sourceUrls: ["https://x.com/unknown/status/400000"] },
      { finding: "One voice", sourceUrls: [first.canonicalUrl, third.canonicalUrl] },
      { finding: "Two voices", sourceUrls: [first.canonicalUrl, second.canonicalUrl, first.canonicalUrl] },
    ];

    expect(groundCitedFindings(findings, sources, 2)).toEqual([
      { finding: "Two voices", sourceUrls: [first.canonicalUrl, second.canonicalUrl] },
    ]);
    expect(hasEnoughEvidence([first, second])).toBe(false);
    expect(hasEnoughEvidence([first, third, source("400000", "Writer")])).toBe(false);
    expect(hasEnoughEvidence([first, second, third])).toBe(true);
  });

  it("honors narrow evidence windows and excludes future or missing timestamps", () => {
    const now = Date.parse("2026-11-09T08:00:00.000Z");
    expect(researchWindowHours("What changed in the past 6 hours?")).toBe(6);
    expect(researchWindowHours("What changed in the last 2 weeks?")).toBe(336);
    expect(researchWindowHours("What should I create about local SEO today? Use recent X posts.")).toBe(168);
    expect(researchWindowHours("What are founders talking about on X today?")).toBe(24);
    expect(researchWindowHours("Find SEO trends today")).toBe(24);
    expect(isWithinResearchWindow(first.publishedAt, 6, now)).toBe(false);
    expect(isWithinResearchWindow(first.publishedAt, 24, now)).toBe(true);
    expect(isWithinResearchWindow("2026-11-10T00:00:00.000Z", 168, now)).toBe(false);
    expect(isWithinResearchWindow("", 168, now)).toBe(false);
  });

  it("gives initial searches their full allowance and skips late refinement calls", () => {
    expect(researchRetrievalTimeoutMs(12_000, true)).toBe(26_000);
    expect(researchRetrievalTimeoutMs(30_000, false)).toBe(24_000);
    expect(researchRetrievalTimeoutMs(34_000, false)).toBeNull();
    expect(researchRetrievalTimeoutMs(46_500, true)).toBeNull();
  });

  it("displays only observed metrics, preserving zero and accounting for gaps", () => {
    const metrics = summarizeObservedMetrics([{ ...first, likes: 0, reposts: 12 }, second]);
    expect(metrics?.observedHighlights).toEqual(["@writer · 0 likes, 12 reposts"]);
    expect(metrics?.unavailableMetricsNote).toContain("2 of 2 posts");
  });
});
