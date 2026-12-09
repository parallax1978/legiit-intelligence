import { NextResponse } from "next/server";
import { AuthError, requireAdminUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface UsageRow {
  id: string;
  provider: string;
  model_name: string | null;
  endpoint: string;
  operation: string;
  request_count: number;
  records_returned: number;
  unique_records_ingested: number;
  duplicate_records_skipped: number;
  tokens_in: number;
  tokens_out: number;
  cached_tokens: number;
  reasoning_tokens: number;
  x_search_calls: number;
  x_posts_fetched: number;
  x_users_fetched: number;
  http_status: number | null;
  latency_ms: number | null;
  actual_cost_usd: number | null;
  estimated_cost_usd: number;
  cost_source: "provider_reported" | "estimated" | "cached" | null;
  cache_hit: boolean;
  user_id: string | null;
  session_id: string | null;
  agent_type: string | null;
  created_at: string;
}

function round6(n: number): number {
  return Number(n.toFixed(6));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export async function GET() {
  try {
    await requireAdminUser();
    const db = createServiceRoleClient();
    if (!db) {
      return NextResponse.json({ error: "Supabase service client not configured." }, { status: 503 });
    }

    const nowMs = Date.now();
    const cutoff24h = nowMs - 24 * 3_600_000;
    const cutoff7d = nowMs - 7 * 86_400_000;
    const cutoff30d = nowMs - 30 * 86_400_000;
    const nowIso = new Date(nowMs).toISOString();

    const [
      { data: usageRows },
      { count: activePostsCount },
      { count: postMetricsCount },
      { count: activeCreatorsCount },
      { count: usersCount },
      { count: researchSessionsCount },
      { count: researchTurnsCount },
      { data: turnsCostRows },
      { data: semanticCacheRows },
      { count: aiCacheCount },
      { count: activeCooldownCount },
    ] = await Promise.all([
      db
        .from("provider_usage")
        .select(
          "id, provider, model_name, endpoint, operation, request_count, records_returned, unique_records_ingested, duplicate_records_skipped, tokens_in, tokens_out, cached_tokens, reasoning_tokens, x_search_calls, x_posts_fetched, x_users_fetched, http_status, latency_ms, actual_cost_usd, estimated_cost_usd, cost_source, cache_hit, user_id, session_id, agent_type, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(5000),
      db.from("posts").select("id", { count: "exact", head: true }).eq("deletion_state", "active"),
      db.from("post_metrics").select("id", { count: "exact", head: true }),
      db
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("deletion_state", "active"),
      db.from("user_profiles").select("id", { count: "exact", head: true }),
      db.from("research_sessions").select("id", { count: "exact", head: true }),
      db.from("research_turns").select("id", { count: "exact", head: true }),
      db.from("research_turns").select("xai_cost_usd").limit(2000),
      db.from("research_semantic_cache").select("hit_count, expires_at").limit(1000),
      db.from("ai_classification_cache").select("id", { count: "exact", head: true }),
      db
        .from("query_dedupe_ledger")
        .select("query_hash", { count: "exact", head: true })
        .gt("cooldown_until", nowIso),
    ]);

    const rows = (usageRows ?? []) as UsageRow[];

    let totalProviderReportedUsd = 0;
    let totalEstimatedOnlyUsd = 0;
    let daily24hUsd = 0;
    let daily24hProviderReportedUsd = 0;
    let daily24hEstimatedUsd = 0;
    let weekly7dUsd = 0;
    let monthly30dUsd = 0;

    let liveApiRequests = 0;
    let cacheHitsCount = 0;
    let totalTokensIn = 0;
    let totalCachedTokens = 0;
    let totalTokensOut = 0;
    let totalReasoningTokens = 0;
    let totalXSearchCalls = 0;
    let totalXPostsFetched = 0;
    let totalXUsersFetched = 0;
    let zeroResultCallsCount = 0;
    let zeroResultWasteUsd = 0;
    let totalRecordsReturned = 0;
    let totalDuplicatesSkipped = 0;
    let totalBackgroundSpendUsd = 0;
    let totalBackgroundCalls = 0;

    const distinctAttributedUsers = new Set<string>();
    const modelMap = new Map<
      string,
      {
        modelName: string;
        requests: number;
        cacheHits: number;
        tokensIn: number;
        cachedTokens: number;
        tokensOut: number;
        reasoningTokens: number;
        actualCostUsd: number;
        estimatedCostUsd: number;
        totalCostUsd: number;
      }
    >();
    const opMap = new Map<
      string,
      {
        operation: string;
        endpoint: string;
        requests: number;
        cacheHits: number;
        recordsReturned: number;
        uniqueIngested: number;
        actualCostUsd: number;
        estimatedCostUsd: number;
        totalCostUsd: number;
        totalLatencyMs: number;
      }
    >();
    const agentMap = new Map<
      string,
      {
        agentType: string;
        requests: number;
        cacheHits: number;
        uniqueIngested: number;
        actualCostUsd: number;
        estimatedCostUsd: number;
        totalCostUsd: number;
      }
    >();

    for (const r of rows) {
      const isCached = Boolean(r.cache_hit) || r.cost_source === "cached";
      const isProviderReported =
        !isCached && (r.cost_source === "provider_reported" || r.actual_cost_usd != null);
      const actualVal = isProviderReported
        ? Number(r.actual_cost_usd ?? r.estimated_cost_usd ?? 0)
        : 0;
      const estimatedVal = !isCached && !isProviderReported ? Number(r.estimated_cost_usd ?? 0) : 0;
      const effectiveCost = actualVal + estimatedVal;
      const reqCount = isCached ? 0 : Math.max(1, Number(r.request_count ?? 1));
      const ts = new Date(r.created_at).getTime();

      if (isCached) {
        cacheHitsCount += 1;
      } else {
        liveApiRequests += reqCount;
      }

      totalProviderReportedUsd += actualVal;
      totalEstimatedOnlyUsd += estimatedVal;

      if (ts >= cutoff24h) {
        daily24hUsd += effectiveCost;
        daily24hProviderReportedUsd += actualVal;
        daily24hEstimatedUsd += estimatedVal;
      }
      if (ts >= cutoff7d) weekly7dUsd += effectiveCost;
      if (ts >= cutoff30d) monthly30dUsd += effectiveCost;

      totalTokensIn += Number(r.tokens_in ?? 0);
      totalCachedTokens += Number(r.cached_tokens ?? 0);
      totalTokensOut += Number(r.tokens_out ?? 0);
      totalReasoningTokens += Number(r.reasoning_tokens ?? 0);
      totalXSearchCalls += Number(r.x_search_calls ?? (r.endpoint.includes("/v1/responses") && !isCached ? reqCount : 0));
      totalXPostsFetched += Number(r.x_posts_fetched ?? 0);
      totalXUsersFetched += Number(r.x_users_fetched ?? 0);
      totalRecordsReturned += Number(r.records_returned ?? 0);
      totalDuplicatesSkipped += Number(r.duplicate_records_skipped ?? 0);

      if (!isCached && Number(r.records_returned ?? 0) === 0 && effectiveCost > 0) {
        zeroResultCallsCount += 1;
        zeroResultWasteUsd += effectiveCost;
      }

      if (r.user_id) distinctAttributedUsers.add(r.user_id);

      const agentKey = r.agent_type || "unattributed";
      if (agentKey.startsWith("agent_") || agentKey.startsWith("background_")) {
        totalBackgroundSpendUsd += effectiveCost;
        if (!isCached) totalBackgroundCalls += reqCount;
      }

      const modelKey = r.model_name || "grok-4.20-0309-non-reasoning";
      const mEntry = modelMap.get(modelKey) ?? {
        modelName: modelKey,
        requests: 0,
        cacheHits: 0,
        tokensIn: 0,
        cachedTokens: 0,
        tokensOut: 0,
        reasoningTokens: 0,
        actualCostUsd: 0,
        estimatedCostUsd: 0,
        totalCostUsd: 0,
      };
      mEntry.requests += reqCount;
      if (isCached) mEntry.cacheHits += 1;
      mEntry.tokensIn += Number(r.tokens_in ?? 0);
      mEntry.cachedTokens += Number(r.cached_tokens ?? 0);
      mEntry.tokensOut += Number(r.tokens_out ?? 0);
      mEntry.reasoningTokens += Number(r.reasoning_tokens ?? 0);
      mEntry.actualCostUsd += actualVal;
      mEntry.estimatedCostUsd += estimatedVal;
      mEntry.totalCostUsd += effectiveCost;
      modelMap.set(modelKey, mEntry);

      const opKey = `${r.operation}::${r.endpoint}`;
      const oEntry = opMap.get(opKey) ?? {
        operation: r.operation,
        endpoint: r.endpoint,
        requests: 0,
        cacheHits: 0,
        recordsReturned: 0,
        uniqueIngested: 0,
        actualCostUsd: 0,
        estimatedCostUsd: 0,
        totalCostUsd: 0,
        totalLatencyMs: 0,
      };
      oEntry.requests += reqCount;
      if (isCached) oEntry.cacheHits += 1;
      oEntry.recordsReturned += Number(r.records_returned ?? 0);
      oEntry.uniqueIngested += Number(r.unique_records_ingested ?? 0);
      oEntry.actualCostUsd += actualVal;
      oEntry.estimatedCostUsd += estimatedVal;
      oEntry.totalCostUsd += effectiveCost;
      oEntry.totalLatencyMs += Number(r.latency_ms ?? 0);
      opMap.set(opKey, oEntry);

      const aEntry = agentMap.get(agentKey) ?? {
        agentType: agentKey,
        requests: 0,
        cacheHits: 0,
        uniqueIngested: 0,
        actualCostUsd: 0,
        estimatedCostUsd: 0,
        totalCostUsd: 0,
      };
      aEntry.requests += reqCount;
      if (isCached) aEntry.cacheHits += 1;
      aEntry.uniqueIngested += Number(r.unique_records_ingested ?? 0);
      aEntry.actualCostUsd += actualVal;
      aEntry.estimatedCostUsd += estimatedVal;
      aEntry.totalCostUsd += effectiveCost;
      agentMap.set(agentKey, aEntry);
    }

    const totalSpendUsd = totalProviderReportedUsd + totalEstimatedOnlyUsd;
    const totalPosts = activePostsCount ?? 0;
    const totalObservations = postMetricsCount ?? 0;
    const totalCreators = activeCreatorsCount ?? 0;
    const totalUsers = usersCount ?? 0;
    const totalSessions = researchSessionsCount ?? 0;
    const totalTurns = researchTurnsCount ?? 0;
    const turnsCostSum = (turnsCostRows ?? []).reduce(
      (sum, row) => sum + Number(row.xai_cost_usd ?? 0),
      0
    );

    const activeSemanticCacheEntries = (semanticCacheRows ?? []).filter(
      (c) => new Date(String(c.expires_at)).getTime() > nowMs
    ).length;
    const totalSemanticCacheHits = (semanticCacheRows ?? []).reduce(
      (sum, c) => sum + Number(c.hit_count ?? 0),
      0
    );

    const totalAttempts = liveApiRequests + cacheHitsCount;
    const cacheHitRatePct = totalAttempts > 0 ? round2((cacheHitsCount / totalAttempts) * 100) : 0;

    // Combine explicit per-call duplicate skips with DB-level post_metrics observation overlap
    const dbDuplicateObservations = Math.max(0, totalObservations - totalPosts);
    const duplicateRetrievalRatePct =
      totalObservations > 0
        ? round2((dbDuplicateObservations / totalObservations) * 100)
        : totalRecordsReturned > 0
          ? round2((totalDuplicatesSkipped / totalRecordsReturned) * 100)
          : 0;

    const productiveSpendUsd = Math.max(0, totalSpendUsd - zeroResultWasteUsd);

    const byModel = Array.from(modelMap.values())
      .map((m) => ({
        ...m,
        actualCostUsd: round6(m.actualCostUsd),
        estimatedCostUsd: round6(m.estimatedCostUsd),
        totalCostUsd: round6(m.totalCostUsd),
        avgCostPerRequestUsd: m.requests > 0 ? round6(m.totalCostUsd / m.requests) : 0,
        shareOfSpendPct: totalSpendUsd > 0 ? round2((m.totalCostUsd / totalSpendUsd) * 100) : 0,
      }))
      .sort((a, b) => b.totalCostUsd - a.totalCostUsd);

    const byOperation = Array.from(opMap.values())
      .map((o) => ({
        operation: o.operation,
        endpoint: o.endpoint,
        requests: o.requests,
        cacheHits: o.cacheHits,
        recordsReturned: o.recordsReturned,
        uniqueIngested: o.uniqueIngested,
        actualCostUsd: round6(o.actualCostUsd),
        estimatedCostUsd: round6(o.estimatedCostUsd),
        totalCostUsd: round6(o.totalCostUsd),
        avgCostPerRequestUsd: o.requests > 0 ? round6(o.totalCostUsd / o.requests) : 0,
        avgLatencyMs: o.requests > 0 ? Math.round(o.totalLatencyMs / o.requests) : 0,
        shareOfSpendPct: totalSpendUsd > 0 ? round2((o.totalCostUsd / totalSpendUsd) * 100) : 0,
      }))
      .sort((a, b) => b.totalCostUsd - a.totalCostUsd);

    const byAgent = Array.from(agentMap.values())
      .map((a) => ({
        ...a,
        actualCostUsd: round6(a.actualCostUsd),
        estimatedCostUsd: round6(a.estimatedCostUsd),
        totalCostUsd: round6(a.totalCostUsd),
        avgCostPerCallUsd: a.requests > 0 ? round6(a.totalCostUsd / a.requests) : 0,
        shareOfSpendPct: totalSpendUsd > 0 ? round2((a.totalCostUsd / totalSpendUsd) * 100) : 0,
      }))
      .sort((a, b) => b.totalCostUsd - a.totalCostUsd);

    const topExpensiveCalls = [...rows]
      .filter((r) => !r.cache_hit)
      .sort((a, b) => Number(b.actual_cost_usd ?? b.estimated_cost_usd ?? 0) - Number(a.actual_cost_usd ?? a.estimated_cost_usd ?? 0))
      .slice(0, 10)
      .map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        operation: r.operation,
        modelName: r.model_name || "grok-4.20-0309-non-reasoning",
        agentType: r.agent_type || "unattributed",
        costUsd: round6(Number(r.actual_cost_usd ?? r.estimated_cost_usd ?? 0)),
        costSource: r.cost_source || (r.actual_cost_usd != null ? "provider_reported" : "estimated"),
        recordsReturned: Number(r.records_returned ?? 0),
        latencyMs: Number(r.latency_ms ?? 0),
      }));

    return NextResponse.json({
      generatedAt: nowIso,
      totals: {
        totalSpendUsd: round6(totalSpendUsd),
        actualProviderReportedUsd: round6(totalProviderReportedUsd),
        estimatedOnlyUsd: round6(totalEstimatedOnlyUsd),
        providerReportedSharePct:
          totalSpendUsd > 0 ? round2((totalProviderReportedUsd / totalSpendUsd) * 100) : 100,
        liveApiRequests,
        cacheHitsCount,
        totalTokensIn,
        totalCachedTokens,
        cachedTokenSharePct:
          totalTokensIn > 0 ? round2((totalCachedTokens / totalTokensIn) * 100) : 0,
        totalTokensOut,
        totalReasoningTokens,
        totalXSearchCalls,
        totalXPostsFetched,
        totalXUsersFetched,
      },
      windows: {
        daily24hUsd: round6(daily24hUsd),
        daily24hProviderReportedUsd: round6(daily24hProviderReportedUsd),
        daily24hEstimatedUsd: round6(daily24hEstimatedUsd),
        weekly7dUsd: round6(weekly7dUsd),
        monthly30dUsd: round6(monthly30dUsd),
        projectedMonthlyFrom24hUsd: round2(daily24hUsd * 30),
        projectedMonthlyFrom7dUsd: round2((weekly7dUsd / 7) * 30),
      },
      unitEconomics: {
        totalUsers,
        activeAttributedUsers: distinctAttributedUsers.size,
        costPerUserUsd: totalUsers > 0 ? round6(totalSpendUsd / totalUsers) : null,
        totalResearchSessions: totalSessions,
        totalResearchTurns: totalTurns,
        costPerResearchSessionUsd:
          totalSessions > 0 ? round6(turnsCostSum / totalSessions) : null,
        totalBackgroundSpendUsd: round6(totalBackgroundSpendUsd),
        totalBackgroundCalls,
        costPerBackgroundCallUsd:
          totalBackgroundCalls > 0 ? round6(totalBackgroundSpendUsd / totalBackgroundCalls) : null,
        totalUniquePosts: totalPosts,
        costPerUniquePostUsd: totalPosts > 0 ? round6(totalSpendUsd / totalPosts) : null,
        productiveCostPerUniquePostUsd:
          totalPosts > 0 ? round6(productiveSpendUsd / totalPosts) : null,
        totalUniqueCreators: totalCreators,
        costPerUniqueCreatorUsd: totalCreators > 0 ? round6(totalSpendUsd / totalCreators) : null,
      },
      efficiency: {
        cacheHitRatePct,
        duplicateRetrievalRatePct,
        dbDuplicateObservations,
        explicitDuplicatesSkipped: totalDuplicatesSkipped,
        zeroResultCallsCount,
        zeroResultWasteUsd: round6(zeroResultWasteUsd),
        zeroResultWastePct:
          totalSpendUsd > 0 ? round2((zeroResultWasteUsd / totalSpendUsd) * 100) : 0,
      },
      cachingHealth: {
        activeSemanticCacheEntries,
        totalSemanticCacheHits,
        aiClassificationCacheEntries: aiCacheCount ?? 0,
        activeDedupeCooldownQueries: activeCooldownCount ?? 0,
      },
      byModel,
      byOperation,
      byAgent,
      topExpensiveCalls,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Failed to load cost intelligence analytics." },
      { status: 500 }
    );
  }
}
