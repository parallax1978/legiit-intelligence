import "server-only";
import type { createServiceRoleClient } from "@/lib/supabase/server";
import { hashNormalizedQuery, normalizeQueryForDedupe } from "@/lib/discovery/scheduler";

type Database = NonNullable<ReturnType<typeof createServiceRoleClient>>;

interface LiveSearchClaim {
  queryHash: string;
  expiresAt: string;
  executionsCount: number;
}

/** Claim a query before spending on Grok. The lock expires if the caller stops. */
export async function claimLiveSearchQuery(
  db: Database,
  query: string
): Promise<LiveSearchClaim | null> {
  const normalizedQuery = normalizeQueryForDedupe(query);
  if (!normalizedQuery) return null;

  const queryHash = hashNormalizedQuery(normalizedQuery);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 120_000).toISOString();
  const { data: inserted, error: insertError } = await db
    .from("query_dedupe_ledger")
    .upsert(
      {
        query_hash: queryHash,
        normalized_query: normalizedQuery,
        cooldown_until: expiresAt,
        executions_count: 0,
      },
      { onConflict: "query_hash", ignoreDuplicates: true }
    )
    .select("executions_count")
    .maybeSingle();
  if (insertError) throw insertError;
  if (inserted) return { queryHash, expiresAt, executionsCount: 0 };

  const { data: claimed, error: claimError } = await db
    .from("query_dedupe_ledger")
    .update({ cooldown_until: expiresAt })
    .eq("query_hash", queryHash)
    .lte("cooldown_until", now.toISOString())
    .select("executions_count")
    .maybeSingle();
  if (claimError) throw claimError;
  return claimed
    ? { queryHash, expiresAt, executionsCount: Number(claimed.executions_count) }
    : null;
}

export async function completeLiveSearchQuery(
  db: Database,
  claim: LiveSearchClaim,
  result: { postsFetched: number; uniqueIngested: number; costUsd: number; cooldownHours: number }
): Promise<void> {
  const now = new Date();
  const { error } = await db
    .from("query_dedupe_ledger")
    .update({
      last_executed_at: now.toISOString(),
      executions_count: claim.executionsCount + 1,
      last_posts_fetched: result.postsFetched,
      last_unique_ingested: result.uniqueIngested,
      last_cost_usd: result.costUsd,
      cooldown_until: new Date(now.getTime() + result.cooldownHours * 3_600_000).toISOString(),
    })
    .eq("query_hash", claim.queryHash)
    .eq("cooldown_until", claim.expiresAt);
  if (error) console.error("Could not record completed Grok query cooldown", error.code);
}
