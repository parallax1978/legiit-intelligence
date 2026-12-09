import { expect, it, vi } from "vitest";
import { refreshExistingPostMetrics } from "@/lib/ingestion/pipeline";
import type { NormalizedPost } from "@/lib/providers/types";

const mocks = vi.hoisted(() => ({ database: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: mocks.database }));

function observation(externalId: string): NormalizedPost {
  return {
    externalId,
    provenance: { provider: "xai_grok" },
    metrics: {
      observedAt: "2026-12-09T13:00:00.000Z",
      impressions: 10_000,
      likes: 500,
      replies: null,
      reposts: null,
      quotes: null,
      bookmarks: null,
      rawMetricKeys: ["impressions", "likes"],
    },
  } as NormalizedPost;
}

it("stores passive observations for active indexed posts without replacing a qualified snapshot", async () => {
  const active = { is_protected: false, deletion_state: "active" };
  const indexed = [
    { id: "qualified", external_id: "10000", profiles: active, provenance: { performanceQualification: {} } },
    { id: "unqualified", external_id: "10001", profiles: active, provenance: {} },
    { id: "protected", external_id: "10002", profiles: { ...active, is_protected: true }, provenance: {} },
  ];
  const update = vi.fn().mockReturnThis();
  const snapshots = vi.fn(async () => ({ error: null }));
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    in: vi.fn(async () => ({ data: indexed, error: null })),
    maybeSingle: vi.fn(async () => ({ data: { id: "unqualified" } })),
    update,
  };
  const from = vi.fn((table: string) => table === "posts" ? query : { insert: snapshots });
  mocks.database.mockReturnValue({ from });

  const result = await refreshExistingPostMetrics([
    observation("10000"), observation("10001"), observation("10002"), observation("10003"),
  ]);

  expect(result).toEqual({ snapshotsInserted: 2, duplicatePostsUpdated: 1 });
  expect(from.mock.calls.every(([table]) => table === "posts" || table === "post_metrics")).toBe(true);
  expect(snapshots).toHaveBeenCalledTimes(2);
  expect(snapshots).toHaveBeenCalledWith(expect.objectContaining({ post_id: "qualified", likes: 500 }));
  expect(snapshots).toHaveBeenCalledWith(expect.objectContaining({ post_id: "unqualified", likes: 500 }));
  expect(update).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ latest_likes: 500 }));
  expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ provenance: expect.anything() }));
  expect(query.eq).toHaveBeenCalledWith("id", "unqualified");
});
