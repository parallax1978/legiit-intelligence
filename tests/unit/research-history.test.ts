import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { loadResearchHistory } from "@/lib/intelligence/research-history";

const existingTurn = {
  turn_index: 1,
  user_prompt: "First question",
  report: { executiveSummary: "First answer" },
  verified_sources: [{ externalId: "10001", text: "Post missing from the index" }],
};

const removedTurn = {
  turn_index: 2,
  user_prompt: "Second question",
  report: { executiveSummary: "Text derived from removed post" },
  verified_sources: [{ externalId: "10002", text: "Removed excerpt" }],
  generated_content: [{ body: "Draft derived from removed post" }],
};

const subsequentTurn = {
  turn_index: 3,
  user_prompt: "Follow-up question",
  report: { executiveSummary: "Restates second answer without citing it" },
  verified_sources: [],
};

function historyDatabase(removedIds: string[], evidenceError = false) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({
      data: [existingTurn, removedTurn, subsequentTurn],
      error: null,
    }),
    neq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({
      data: removedIds.map((external_id) => ({ external_id })),
      error: evidenceError ? new Error("Unavailable") : null,
    }),
  };
  return {
    db: { from: vi.fn(() => chain) } as unknown as SupabaseClient,
    chain,
  };
}

describe("Saved research source removals", () => {
  it("withholds full affected answers and later answers that depend on them", async () => {
    const { db, chain } = historyDatabase(["10002"]);
    const history = await loadResearchHistory(db, "session-id", 3);

    expect(chain.neq).toHaveBeenCalledWith("deletion_state", "active");
    expect(chain.in).toHaveBeenCalledWith("external_id", ["10001", "10002"]);
    expect(history.containsRemovedSources).toBe(true);
    expect(history.turns[0]).toEqual(existingTurn);
    expect(history.turns.slice(1).map((turn) => turn.report.evidenceStatus)).toEqual([
      "unavailable",
      "unavailable",
    ]);
    expect(JSON.stringify(history)).not.toMatch(/Removed excerpt|derived from removed post|Restates second answer/);
  });

  it("retains evidence that has no corresponding indexed row", async () => {
    const { db } = historyDatabase([]);
    const history = await loadResearchHistory(db, "session-id", 3);

    expect(history.containsRemovedSources).toBe(false);
    expect(history.turns).toEqual([existingTurn, removedTurn, subsequentTurn]);
  });

  it("withholds history if the source status check fails", async () => {
    const { db } = historyDatabase([], true);

    await expect(loadResearchHistory(db, "session-id", 3)).rejects.toMatchObject({ status: 503 });
  });
});
