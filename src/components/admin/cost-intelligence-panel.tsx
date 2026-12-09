"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Cpu,
  Database,
  DollarSign,
  Layers,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

interface CostIntelligencePayload {
  generatedAt: string;
  totals: {
    totalSpendUsd: number;
    actualProviderReportedUsd: number;
    estimatedOnlyUsd: number;
    providerReportedSharePct: number;
    liveApiRequests: number;
    cacheHitsCount: number;
    totalTokensIn: number;
    totalCachedTokens: number;
    cachedTokenSharePct: number;
    totalTokensOut: number;
    totalReasoningTokens: number;
    totalXSearchCalls: number;
    totalXPostsFetched: number;
    totalXUsersFetched: number;
  };
  windows: {
    daily24hUsd: number;
    daily24hProviderReportedUsd: number;
    daily24hEstimatedUsd: number;
    weekly7dUsd: number;
    monthly30dUsd: number;
    projectedMonthlyFrom24hUsd: number;
    projectedMonthlyFrom7dUsd: number;
  };
  unitEconomics: {
    totalUsers: number;
    activeAttributedUsers: number;
    costPerUserUsd: number | null;
    totalResearchSessions: number;
    totalResearchTurns: number;
    costPerResearchSessionUsd: number | null;
    totalBackgroundSpendUsd: number;
    totalBackgroundCalls: number;
    costPerBackgroundCallUsd: number | null;
    totalUniquePosts: number;
    costPerUniquePostUsd: number | null;
    productiveCostPerUniquePostUsd: number | null;
    totalUniqueCreators: number;
    costPerUniqueCreatorUsd: number | null;
  };
  efficiency: {
    cacheHitRatePct: number;
    duplicateRetrievalRatePct: number;
    dbDuplicateObservations: number;
    explicitDuplicatesSkipped: number;
    zeroResultCallsCount: number;
    zeroResultWasteUsd: number;
    zeroResultWastePct: number;
  };
  cachingHealth: {
    activeSemanticCacheEntries: number;
    totalSemanticCacheHits: number;
    aiClassificationCacheEntries: number;
    activeDedupeCooldownQueries: number;
  };
  byModel: Array<{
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
    avgCostPerRequestUsd: number;
    shareOfSpendPct: number;
  }>;
  byOperation: Array<{
    operation: string;
    endpoint: string;
    requests: number;
    cacheHits: number;
    recordsReturned: number;
    uniqueIngested: number;
    actualCostUsd: number;
    estimatedCostUsd: number;
    totalCostUsd: number;
    avgCostPerRequestUsd: number;
    avgLatencyMs: number;
    shareOfSpendPct: number;
  }>;
  byAgent: Array<{
    agentType: string;
    requests: number;
    cacheHits: number;
    uniqueIngested: number;
    actualCostUsd: number;
    estimatedCostUsd: number;
    totalCostUsd: number;
    avgCostPerCallUsd: number;
    shareOfSpendPct: number;
  }>;
  topExpensiveCalls: Array<{
    id: string;
    createdAt: string;
    operation: string;
    modelName: string;
    agentType: string;
    costUsd: number;
    costSource: string;
    recordsReturned: number;
    latencyMs: number;
  }>;
}

function fmtUsd(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Unavailable";
  return `$${value.toFixed(digits)}`;
}

export function CostIntelligencePanel() {
  const [data, setData] = useState<CostIntelligencePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/cost-intelligence", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setData((await res.json()) as CostIntelligencePayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cost intelligence.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <section className="surface-card rounded-2xl p-6 text-sm text-[#667085]">
        Loading xAI Grok Cost Intelligence telemetry...
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="surface-card rounded-2xl p-6 text-sm text-red-600 dark:text-red-400">
        Cost Intelligence unavailable: {error ?? "No telemetry payload returned."}
      </section>
    );
  }

  return (
    <section className="surface-card rounded-2xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#8A12DC] dark:text-[#F472C4]">
            <DollarSign className="h-4 w-4" />
            Administrative Cost Intelligence
          </div>
          <h2 className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            xAI Grok Spend, Efficiency & Unit Economics
          </h2>
          <p className="mt-0.5 text-xs text-[#667085] dark:text-[#98A2B3]">
            Complete spending visibility with strict separation between{" "}
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Provider-Reported (xAI cost_in_usd_ticks)
            </span>{" "}
            and{" "}
            <span className="font-semibold text-amber-700 dark:text-amber-400">
              Estimated
            </span>{" "}
            costs. Zero arbitrary spending caps or approval blockers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D0D5DD] dark:border-[#344054] px-3.5 py-2 text-xs font-semibold hover:bg-[#F9FAFB] dark:hover:bg-[#1D2939] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Telemetry
        </button>
      </div>

      {/* Primary Expenditure & Projection Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1">
          <div className="text-xs font-medium text-[#667085]">Total Logged Expenditure</div>
          <div className="text-2xl font-bold text-[#101828] dark:text-white">
            {fmtUsd(data.totals.totalSpendUsd, 4)}
          </div>
          <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3 w-3" />
              Actual: {fmtUsd(data.totals.actualProviderReportedUsd, 4)} (
              {data.totals.providerReportedSharePct}%)
            </span>
            <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
              Estimated: {fmtUsd(data.totals.estimatedOnlyUsd, 4)}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1">
          <div className="text-xs font-medium text-[#667085]">Daily / Weekly / Monthly</div>
          <div className="text-2xl font-bold text-[#101828] dark:text-white">
            {fmtUsd(data.windows.daily24hUsd, 4)}
            <span className="ml-1 text-xs font-normal text-[#667085]">/ 24h</span>
          </div>
          <div className="text-xs text-[#475467] dark:text-[#98A2B3] space-y-0.5 pt-1">
            <div>7d Spend: {fmtUsd(data.windows.weekly7dUsd, 4)}</div>
            <div>30d Spend: {fmtUsd(data.windows.monthly30dUsd, 4)}</div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#667085]">
            <TrendingUp className="h-3.5 w-3.5 text-[#8A12DC]" />
            Projected Monthly Spend
          </div>
          <div className="text-2xl font-bold text-[#101828] dark:text-white">
            {fmtUsd(data.windows.projectedMonthlyFrom7dUsd, 2)}
            <span className="ml-1 text-xs font-normal text-[#667085]">/ mo (7d pace)</span>
          </div>
          <div className="text-xs text-[#475467] dark:text-[#98A2B3] pt-1">
            From 24h run-rate: {fmtUsd(data.windows.projectedMonthlyFrom24hUsd, 2)}/mo
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#667085]">
            <Database className="h-3.5 w-3.5 text-[#EB47AC]" />
            Efficiency & Waste Signals
          </div>
          <div className="text-2xl font-bold text-[#101828] dark:text-white">
            {data.efficiency.cacheHitRatePct.toFixed(1)}%
            <span className="ml-1 text-xs font-normal text-[#667085]">cache hit rate</span>
          </div>
          <div className="text-xs text-[#475467] dark:text-[#98A2B3] space-y-0.5 pt-1">
            <div>Duplicate retrieval: {data.efficiency.duplicateRetrievalRatePct.toFixed(1)}%</div>
            <div>
              Zero-result waste: {fmtUsd(data.efficiency.zeroResultWasteUsd, 4)} (
              {data.efficiency.zeroResultWastePct.toFixed(1)}%)
            </div>
          </div>
        </div>
      </div>

      {/* Unit Economics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Cost / Registered User</div>
          <div className="mt-1 text-lg font-bold">
            {fmtUsd(data.unitEconomics.costPerUserUsd, 4)}
          </div>
          <div className="text-[11px] text-[#667085]">{data.unitEconomics.totalUsers} users</div>
        </div>
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Cost / Research Session</div>
          <div className="mt-1 text-lg font-bold">
            {fmtUsd(data.unitEconomics.costPerResearchSessionUsd, 4)}
          </div>
          <div className="text-[11px] text-[#667085]">
            {data.unitEconomics.totalResearchSessions} sessions ({data.unitEconomics.totalResearchTurns} turns)
          </div>
        </div>
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Cost / Background Call</div>
          <div className="mt-1 text-lg font-bold">
            {fmtUsd(data.unitEconomics.costPerBackgroundCallUsd, 4)}
          </div>
          <div className="text-[11px] text-[#667085]">
            {data.unitEconomics.totalBackgroundCalls} calls (
            {fmtUsd(data.unitEconomics.totalBackgroundSpendUsd, 2)})
          </div>
        </div>
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Cost / Unique Post</div>
          <div className="mt-1 text-lg font-bold">
            {fmtUsd(data.unitEconomics.costPerUniquePostUsd, 4)}
          </div>
          <div className="text-[11px] text-[#667085]">
            {data.unitEconomics.totalUniquePosts} posts (prod:{" "}
            {fmtUsd(data.unitEconomics.productiveCostPerUniquePostUsd, 4)})
          </div>
        </div>
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Cost / Unique Creator</div>
          <div className="mt-1 text-lg font-bold">
            {fmtUsd(data.unitEconomics.costPerUniqueCreatorUsd, 4)}
          </div>
          <div className="text-[11px] text-[#667085]">
            {data.unitEconomics.totalUniqueCreators} creators
          </div>
        </div>
        <div className="rounded-xl bg-[#F9FAFB] dark:bg-[#111827] p-3.5">
          <div className="text-[11px] font-medium text-[#667085]">Active Cache & Dedupe</div>
          <div className="mt-1 text-lg font-bold">
            {data.cachingHealth.activeSemanticCacheEntries}
            <span className="ml-1 text-xs font-normal text-[#667085]">cached reports</span>
          </div>
          <div className="text-[11px] text-[#667085]">
            {data.cachingHealth.activeDedupeCooldownQueries} active query cooldowns ·{" "}
            {data.cachingHealth.aiClassificationCacheEntries} AI cache rows
          </div>
        </div>
      </div>

      {/* Token & Tool Telemetry Bar */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] px-4 py-3 text-xs tabular-nums">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#101828] dark:text-white">
          <Cpu className="h-3.5 w-3.5 text-[#8A12DC]" />
          Logged Usage:
        </span>
        <span>Live Calls: <strong>{data.totals.liveApiRequests.toLocaleString()}</strong></span>
        <span>Cache Hits: <strong>{data.totals.cacheHitsCount.toLocaleString()}</strong></span>
        <span>x_search Calls: <strong>{data.totals.totalXSearchCalls.toLocaleString()}</strong></span>
        <span>Input Tokens: <strong>{data.totals.totalTokensIn.toLocaleString()}</strong></span>
        <span>
          Cached Tokens: <strong>{data.totals.totalCachedTokens.toLocaleString()}</strong> (
          {data.totals.cachedTokenSharePct}%)
        </span>
        <span>Output Tokens: <strong>{data.totals.totalTokensOut.toLocaleString()}</strong></span>
        <span>Reasoning Tokens: <strong>{data.totals.totalReasoningTokens.toLocaleString()}</strong></span>
      </div>

      {/* Breakdown Tables: By Operation & By Agent / Model */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <BarChart3 className="h-4 w-4 text-[#8A12DC]" />
            Cost by API Operation
          </h3>
          <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] dark:border-[#2B3648]">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-[#F9FAFB] dark:bg-[#111827] text-[#667085]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Operation</th>
                  <th className="px-3 py-2 font-semibold text-right">Calls</th>
                  <th className="px-3 py-2 font-semibold text-right">Actual</th>
                  <th className="px-3 py-2 font-semibold text-right">Est.</th>
                  <th className="px-3 py-2 font-semibold text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
                {data.byOperation.map((op) => (
                  <tr key={`${op.operation}-${op.endpoint}`}>
                    <td className="px-3 py-2">
                      <div className="font-mono font-semibold text-[#101828] dark:text-white">
                        {op.operation}
                      </div>
                      <div className="text-[10px] text-[#667085]">
                        {op.endpoint} · {op.avgLatencyMs}ms avg
                        {op.cacheHits > 0 ? ` · ${op.cacheHits} cached` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">{op.requests}</td>
                    <td className="px-3 py-2 text-right text-emerald-700 dark:text-emerald-400">
                      {fmtUsd(op.actualCostUsd, 4)}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-700 dark:text-amber-400">
                      {fmtUsd(op.estimatedCostUsd, 4)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">{op.shareOfSpendPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-[#EB47AC]" />
              Cost by Background Agent / Workload
            </h3>
            <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] dark:border-[#2B3648]">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-[#F9FAFB] dark:bg-[#111827] text-[#667085]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Agent / Workload</th>
                    <th className="px-3 py-2 font-semibold text-right">Calls</th>
                    <th className="px-3 py-2 font-semibold text-right">Total Spend</th>
                    <th className="px-3 py-2 font-semibold text-right">Avg / Call</th>
                    <th className="px-3 py-2 font-semibold text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
                  {data.byAgent.map((ag) => (
                    <tr key={ag.agentType}>
                      <td className="px-3 py-2 font-mono font-semibold text-[#101828] dark:text-white">
                        {ag.agentType}
                        {ag.cacheHits > 0 && (
                          <span className="ml-1.5 text-[10px] font-normal text-emerald-600">
                            ({ag.cacheHits} hits)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{ag.requests}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {fmtUsd(ag.totalCostUsd, 4)}
                      </td>
                      <td className="px-3 py-2 text-right">{fmtUsd(ag.avgCostPerCallUsd, 4)}</td>
                      <td className="px-3 py-2 text-right">{ag.shareOfSpendPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Cost by Model</h3>
            <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] dark:border-[#2B3648]">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-[#F9FAFB] dark:bg-[#111827] text-[#667085]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Model</th>
                    <th className="px-3 py-2 font-semibold text-right">Calls</th>
                    <th className="px-3 py-2 font-semibold text-right">Tokens In / Out</th>
                    <th className="px-3 py-2 font-semibold text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
                  {data.byModel.map((m) => (
                    <tr key={m.modelName}>
                      <td className="px-3 py-2 font-mono font-semibold">{m.modelName}</td>
                      <td className="px-3 py-2 text-right">{m.requests}</td>
                      <td className="px-3 py-2 text-right">
                        {m.tokensIn.toLocaleString()} / {m.tokensOut.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {fmtUsd(m.totalCostUsd, 4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
