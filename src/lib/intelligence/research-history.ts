import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ResearchSessionError } from "@/lib/intelligence/session-access";
import type { AdaptiveIntelligenceReport } from "@/lib/intelligence/types";

const REMOVED_SOURCES_NOTE =
  "This answer contains material from a source that was removed. Start new research to continue.";

function getSourceIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((source) => {
    const id = source?.externalId;
    const ids = typeof id === "string" && /^\d{5,25}$/.test(id) ? [id] : [];
    const comparatorLinks = source?.performanceQualification?.comparator?.sourceUrls;
    if (Array.isArray(comparatorLinks)) {
      for (const link of comparatorLinks) {
        const match = typeof link === "string"
          ? /^https:\/\/x\.com\/(?:[A-Za-z0-9_]+|i\/web)\/status\/(\d{5,25})$/.exec(link)
          : null;
        if (match?.[1]) ids.push(match[1]);
      }
    }
    return ids;
  });
}

function withholdTurn<T extends { verified_sources: unknown }>(turn: T) {
  const report: AdaptiveIntelligenceReport = {
    evidenceStatus: "unavailable",
    evidenceNote: REMOVED_SOURCES_NOTE,
    headline: "Answer unavailable",
    executiveSummary: REMOVED_SOURCES_NOTE,
    factVsAiNotice: "",
    keyDiscoveries: [],
    contentOpportunities: [],
    followUpSuggestions: [],
    futureResearchLeads: [],
  };
  return {
    ...turn,
    user_prompt: "",
    intent_plan: null,
    report,
    search_rounds: [],
    verified_sources: [],
    content_opportunities: [],
    generated_content: [],
    discovered_creators: [],
    reused_db_count: 0,
    live_fetched_count: 0,
    rejected_irrelevant_count: 0,
    refined_search_performed: false,
  };
}

/** Call only after authorizing access to the parent session. */
export async function loadResearchHistory(db: SupabaseClient, sessionId: string, throughTurn: number) {
  const pageSize = 500;
  const turns = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db
      .from("research_turns")
      .select("*")
      .eq("session_id", sessionId)
      .lte("turn_index", throughTurn)
      .order("turn_index", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new ResearchSessionError("Research history is temporarily unavailable.", 503);
    turns.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const evidenceIds = turns.map((turn) => getSourceIds(turn.verified_sources));
  const allIds = [...new Set(evidenceIds.flat())];
  const removedIds = new Set<string>();
  for (let offset = 0; offset < allIds.length; offset += 100) {
    const { data, error } = await db
      .from("posts")
      .select("external_id")
      .neq("deletion_state", "active")
      .in("external_id", allIds.slice(offset, offset + 100));
    if (error) throw new ResearchSessionError("Unable to check research sources.", 503);
    for (const post of data ?? []) removedIds.add(post.external_id);
  }

  const firstAffectedTurn = evidenceIds.findIndex((ids) => ids.some((id) => removedIds.has(id)));
  // Follow-ups can quote previous answers even when they no longer cite the same post.
  return firstAffectedTurn === -1
    ? { turns, containsRemovedSources: false }
    : {
        turns: turns.map((turn, index) => index < firstAffectedTurn ? turn : withholdTurn(turn)),
        containsRemovedSources: true,
      };
}
