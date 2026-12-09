"use client";

import { useState } from "react";
import { Save, Sliders } from "lucide-react";
import type { IntelligencePolicy } from "@/lib/config/intelligence-policy";

interface PolicyPreset {
  label: string;
  summary: string;
  policy: IntelligencePolicy;
}

interface IntelligencePolicyPanelProps {
  initialPolicy: IntelligencePolicy;
  presets: Record<string, PolicyPreset>;
  busy: boolean;
  onSave: (policy: IntelligencePolicy) => Promise<void>;
}

export function IntelligencePolicyPanel({
  initialPolicy,
  presets,
  busy,
  onSave,
}: IntelligencePolicyPanelProps) {
  const [policy, setPolicy] = useState<IntelligencePolicy>(initialPolicy);
  const [saving, setSaving] = useState(false);

  const updateNum = (key: keyof IntelligencePolicy, value: string, min: number, max: number) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isNaN(parsed)) return;
    setPolicy((prev) => ({
      ...prev,
      [key]: Math.max(min, Math.min(max, parsed)),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(policy);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="surface-card rounded-2xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#8A12DC] dark:text-[#F472C4]">
            <Sliders className="h-4 w-4" />
            Research Quality & Spend Controls
          </div>
          <h2 className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            Background Frequency, Research Depth, Source Requirements & Volume
          </h2>
          <p className="mt-0.5 text-xs text-[#667085] dark:text-[#98A2B3]">
            Changes take effect immediately across live user research, autonomous background
            briefings, and database discovery — no redeployment required.
          </p>
        </div>
      </div>

      {/* Quick Owner Presets */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {Object.entries(presets).map(([key, preset]) => (
          <button
            key={key}
            type="button"
            disabled={busy || saving}
            onClick={() => setPolicy(preset.policy)}
            className="text-left rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-3.5 hover:border-[#8A12DC] transition-colors cursor-pointer"
          >
            <div className="text-xs font-bold text-[#101828] dark:text-white">{preset.label}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#667085] dark:text-[#98A2B3]">
              {preset.summary}
            </p>
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 1. Background Research Frequency */}
          <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[#101828] dark:text-white">
              1. Background Research Frequency
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Homepage Briefing Refresh (hours)
                </span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={policy.agentRefreshHours}
                  onChange={(e) => updateNum("agentRefreshHours", e.target.value, 1, 24)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  How often autonomous agents publish a fresh briefing (1–24h).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Database Discovery Interval (hours)
                </span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={policy.discoveryIntervalHours}
                  onChange={(e) => updateNum("discoveryIntervalHours", e.target.value, 1, 24)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  How often scheduled discovery runs new topic queries (1–24h).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Duplicate Query Cooldown (hours)
                </span>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={policy.discoveryCooldownHours}
                  onChange={(e) => updateNum("discoveryCooldownHours", e.target.value, 1, 72)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Minimum wait before repeating the exact same X search (1–72h).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Metric Refresh Cadence (minutes)
                </span>
                <input
                  type="number"
                  min={30}
                  max={1440}
                  value={policy.freshRefreshMinutes}
                  onChange={(e) => updateNum("freshRefreshMinutes", e.target.value, 30, 1440)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Minimum interval between re-checking engagement on fresh posts.
                </span>
              </label>
            </div>
          </div>

          {/* 2. Research Depth */}
          <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[#101828] dark:text-white">
              2. Research Depth
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Initial Live Search Queries (1–3)
                </span>
                <input
                  type="number"
                  min={1}
                  max={3}
                  value={policy.initialSearchQueries}
                  onChange={(e) => updateNum("initialSearchQueries", e.target.value, 1, 3)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  1 = fast adaptive single angle; 2–3 = broader multi-angle sweep upfront.
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Search Tool Turns per Query (1–2)
                </span>
                <input
                  type="number"
                  min={1}
                  max={2}
                  value={policy.maxSearchTurns}
                  onChange={(e) => updateNum("maxSearchTurns", e.target.value, 1, 2)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  1 = single pass (~2x faster/cheaper); 2 = deeper tool chaining.
                </span>
              </label>

              <label className="sm:col-span-2 flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.enableAdaptiveRefinement}
                  onChange={(e) =>
                    setPolicy((prev) => ({
                      ...prev,
                      enableAdaptiveRefinement: e.target.checked,
                    }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#8A12DC]"
                />
                <span>
                  <span className="font-medium text-[#344054] dark:text-[#D0D5DD] block">
                    Automatic Adaptive Refinement (Round 2)
                  </span>
                  <span className="text-[11px] text-[#667085]">
                    Automatically rewrites and runs a follow-up X search when initial results fall
                    below the minimum verified sources threshold.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* 3. Source Requirements & Caching */}
          <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[#101828] dark:text-white">
              3. Source Requirements & Reuse
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Minimum Verified Sources (3–12)
                </span>
                <input
                  type="number"
                  min={3}
                  max={12}
                  value={policy.minVerifiedSources}
                  onChange={(e) => updateNum("minVerifiedSources", e.target.value, 3, 12)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Relevant posts required before stopping search (higher = deeper reports).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  DB Reuse Threshold (0–15)
                </span>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={policy.dbSufficiencyMinSources}
                  onChange={(e) => updateNum("dbSufficiencyMinSources", e.target.value, 0, 15)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Skip live X search if DB already has this many fresh matches (0 = always search live).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  DB Reuse Freshness Window (hours)
                </span>
                <input
                  type="number"
                  min={6}
                  max={336}
                  value={policy.dbFreshnessHours}
                  onChange={(e) => updateNum("dbFreshnessHours", e.target.value, 6, 336)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Maximum age of stored posts considered fresh enough to reuse (6–336h).
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Shared Report Cache Window (hours)
                </span>
                <input
                  type="number"
                  min={0}
                  max={48}
                  value={policy.semanticCacheTtlHours}
                  onChange={(e) => updateNum("semanticCacheTtlHours", e.target.value, 0, 48)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  How long identical questions share cached reports (0 = disable cache).
                </span>
              </label>
            </div>
          </div>

          {/* 4. Collection Volume & Database Growth */}
          <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[#101828] dark:text-white">
              4. Collection Volume & Database Growth
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Discovery Queries per Cycle (1–15)
                </span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={policy.maxJobsPerCron}
                  onChange={(e) => updateNum("maxJobsPerCron", e.target.value, 1, 15)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  How many topic & user-demand queries run each discovery cycle.
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Posts per Search Call (5–12)
                </span>
                <input
                  type="number"
                  min={5}
                  max={12}
                  value={policy.maxResultsPerSearch}
                  onChange={(e) => updateNum("maxResultsPerSearch", e.target.value, 5, 12)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Target posts fetched per live X search call.
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Auto Creator Timelines / Discovery (0–5)
                </span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={policy.autoTimelineAuthorsPerDiscovery}
                  onChange={(e) =>
                    updateNum("autoTimelineAuthorsPerDiscovery", e.target.value, 0, 5)
                  }
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  0 = fetch creator timelines on demand only; 1–5 = expand creators automatically.
                </span>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium text-[#344054] dark:text-[#D0D5DD]">
                  Fresh Posts Refreshed / Cycle (0–24)
                </span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={policy.maxFreshPostsPerRefresh}
                  onChange={(e) => updateNum("maxFreshPostsPerRefresh", e.target.value, 0, 24)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm tabular-nums"
                />
                <span className="block text-[11px] text-[#667085]">
                  Number of recent posts re-checked for engagement velocity per cycle (0 = off).
                </span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={busy || saving}
            className="inline-flex items-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving Controls..." : "Save Intelligence Controls"}
          </button>
        </div>
      </form>
    </section>
  );
}
