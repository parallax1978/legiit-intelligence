"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { CostIntelligencePanel } from "@/components/admin/cost-intelligence-panel";
import { IntelligencePolicyPanel } from "@/components/admin/intelligence-policy-panel";
import type { IntelligencePolicy } from "@/lib/config/intelligence-policy";

interface AdminOverviewData {
  capabilities: Record<string, unknown>;
  collectionState: {
    collectionEnabled: boolean;
    emergencyStop: boolean;
    rightsVerified: boolean;
    supabaseReachable: boolean;
  };
  coverage: {
    active_posts: number;
    active_creators: number;
    posts_last_24h: number;
    last_post_ingested_at: string | null;
  };
  intelligencePolicy?: IntelligencePolicy;
  policyPresets?: Record<string, { label: string; summary: string; policy: IntelligencePolicy }>;
  jobsSummary: Record<string, number>;
  recentJobs: Array<{
    id: string;
    job_type: string;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: string;
  }>;
  usageSummary: {
    xaiSearchUsd: number;
    xaiAiUsd: number;
    totalXaiUsd: number;
    totalRequests: number;
    totalReturned: number;
    totalUniqueIngested: number;
    duplicateRate: number;
  };
  featureFlags: Array<{
    key: string;
    enabled: boolean;
    description: string;
  }>;
  auditEvents: Array<{
    id: string;
    actor_type: string;
    action: string;
    target_type: string;
    target_id: string | null;
    created_at: string;
  }>;
}

export function AdminConsole() {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTargetType, setDeleteTargetType] = useState<"post" | "profile">("post");
  const [deleteExternalId, setDeleteExternalId] = useState("");
  const [deleteReason, setDeleteReason] = useState("");

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/admin/overview", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as AdminOverviewData);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const callControl = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/admin/controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      setStatusMessage(
        res.ok ? `Success: ${JSON.stringify(json)}` : `Error: ${json.error ?? res.status}`
      );
      await loadOverview();
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return <div className="surface-card rounded-2xl p-6 text-sm">Loading operations console...</div>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
            Admin & Operations Control Plane
          </h1>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
            Owner manages provider spend directly—no mandatory monetary budget caps.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void callControl({
              action: "toggle_emergency_stop",
              enabled: !data.collectionState.emergencyStop,
              reason: data.collectionState.emergencyStop
                ? "Cleared by admin"
                : "Admin emergency stop activated",
            })
          }
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white cursor-pointer ${
            data.collectionState.emergencyStop
              ? "bg-emerald-600 hover:bg-emerald-700"
              : "bg-red-600 hover:bg-red-700"
          }`}
        >
          <AlertOctagon className="h-4 w-4" />
          {data.collectionState.emergencyStop
            ? "Clear Emergency Stop"
            : "Activate Emergency Stop"}
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-[#8A12DC]/40 bg-[#8A12DC]/10 p-3.5 text-xs break-all">
          {statusMessage}
        </div>
      )}

      {/* Collection Gates & Quick Ops */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="surface-card rounded-2xl p-5 space-y-3">
          <div className="text-xs font-semibold uppercase text-[#667085]">
            1. Data-Use Rights Gate
          </div>
          <div className="text-lg font-bold">
            {data.collectionState.rightsVerified ? "Verified" : "Unverified"}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void callControl({
                action: "set_rights_verified",
                verified: !data.collectionState.rightsVerified,
                notes: "Owner verification toggle in Admin",
              })
            }
            className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            {data.collectionState.rightsVerified
              ? "Revoke Rights Flag"
              : "Mark Rights Verified"}
          </button>
        </div>

        <div className="surface-card rounded-2xl p-5 space-y-3">
          <div className="text-xs font-semibold uppercase text-[#667085]">
            2. Collection Master Switch
          </div>
          <div className="text-lg font-bold">
            {data.collectionState.collectionEnabled ? "Active" : "Paused"}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void callControl({
                action: "set_collection_enabled",
                enabled: !data.collectionState.collectionEnabled,
              })
            }
            className="rounded-lg brand-gradient px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            {data.collectionState.collectionEnabled ? "Pause Collection" : "Enable Collection"}
          </button>
        </div>

        <div className="surface-card rounded-2xl p-5 space-y-3">
          <div className="text-xs font-semibold uppercase text-[#667085]">
            3. Live Actions
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void callControl({ action: "run_smoke_test" })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Activity className="h-3.5 w-3.5" /> Grok Smoke Test
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void callControl({ action: "trigger_discovery" })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Queue Discovery
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void callControl({ action: "run_intelligence_agent" })}
              className="inline-flex items-center gap-1 rounded-lg brand-gradient px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" /> Run Intelligence Agent
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void callControl({ action: "trigger_worker" })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" /> Run Worker Batch
            </button>
          </div>
        </div>
      </div>

      {/* Usage & Queue Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 tabular-nums">
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">xAI Grok x_search Spend</div>
          <div className="mt-1 text-xl font-bold">${data.usageSummary.xaiSearchUsd.toFixed(4)}</div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">xAI Grok AI Spend</div>
          <div className="mt-1 text-xl font-bold">
            ${data.usageSummary.xaiAiUsd.toFixed(4)}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Duplicate Rate</div>
          <div className="mt-1 text-xl font-bold">
            {(data.usageSummary.duplicateRate * 100).toFixed(1)}%
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Pending Jobs</div>
          <div className="mt-1 text-xl font-bold">{data.jobsSummary.pending ?? 0}</div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Dead-Letter Jobs</div>
          <div className="mt-1 text-xl font-bold text-red-600 dark:text-red-400">
            {data.jobsSummary.dead_letter ?? 0}
          </div>
        </div>
      </div>

      {/* Administrative Cost Intelligence Dashboard */}
      <CostIntelligencePanel />

      {/* Owner-Configurable Research Quality, Frequency & Collection Volume Controls */}
      {data.intelligencePolicy && data.policyPresets && (
        <IntelligencePolicyPanel
          initialPolicy={data.intelligencePolicy}
          presets={data.policyPresets}
          busy={busy}
          onSave={async (policy) => {
            await callControl({ action: "update_intelligence_policy", policy });
          }}
        />
      )}

      {/* Feature Flags */}
      <section className="surface-card rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-semibold">Feature Flags</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.featureFlags.map((flag) => (
            <div
              key={flag.key}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-3 text-xs"
            >
              <div>
                <div className="font-mono font-semibold">{flag.key}</div>
                <div className="text-[#667085]">{flag.description}</div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void callControl({
                    action: "toggle_feature_flag",
                    key: flag.key,
                    enabled: !flag.enabled,
                  })
                }
                className={`rounded-lg px-3 py-1 font-semibold cursor-pointer ${
                  flag.enabled
                    ? "bg-emerald-600 text-white"
                    : "bg-[#F2F4F7] dark:bg-[#1D2939] text-[#475467] dark:text-[#D0D5DD]"
                }`}
              >
                {flag.enabled ? "ON" : "OFF"}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 24-Hour Compliance Deletion & Tombstone Propagation */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 font-semibold">
          <ShieldAlert className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
          Compliance Tombstone & Deletion Propagation
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void callControl({
              action: "propagate_deletion",
              targetType: deleteTargetType,
              externalId: deleteExternalId.trim(),
              reason: deleteReason.trim(),
            });
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <select
            value={deleteTargetType}
            onChange={(e) => setDeleteTargetType(e.target.value as "post" | "profile")}
            className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm"
          >
            <option value="post">X Post External ID</option>
            <option value="profile">X User External ID</option>
          </select>
          <input
            type="text"
            required
            value={deleteExternalId}
            onChange={(e) => setDeleteExternalId(e.target.value)}
            placeholder="External ID (digits)"
            className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm"
          />
          <input
            type="text"
            required
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="Reason (e.g. X deletion notice)"
            className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" /> Propagate Tombstone
          </button>
        </form>
      </section>

      {/* Recent Jobs & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="surface-card rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-semibold">Recent Queue Jobs</h2>
          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
            {data.recentJobs.map((j) => (
              <div
                key={j.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] p-2.5"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold">{j.job_type}</div>
                  <div className="text-[#667085] truncate">
                    Status: {j.status} &middot; Attempts: {j.attempts}
                    {j.last_error ? ` · ${j.last_error}` : ""}
                  </div>
                </div>
                {j.status === "dead_letter" && (
                  <button
                    type="button"
                    onClick={() => void callControl({ action: "retry_job", jobId: j.id })}
                    className="rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="surface-card rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-[#8A12DC]" /> Audit Log
          </h2>
          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
            {data.auditEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] p-2.5"
              >
                <div className="font-mono font-semibold">{ev.action}</div>
                <div className="text-[#667085]">
                  {ev.actor_type} &middot; {ev.target_type}
                  {ev.target_id ? `:${ev.target_id}` : ""} &middot;{" "}
                  {new Date(ev.created_at).toISOString().slice(0, 19)}Z
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
