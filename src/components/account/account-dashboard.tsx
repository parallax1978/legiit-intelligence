"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unlink,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { UserProfileRecord } from "@/lib/supabase/types";
import { formatNullableMetric } from "@/lib/utils";

interface AccountDashboardProps {
  user: UserProfileRecord;
  xaiConfigured: boolean;
  connectedAccounts: Array<{
    id: string;
    username: string;
    display_name: string | null;
    granted_scopes: string[];
    status: string;
    last_synced_at: string | null;
  }>;
  privateMetrics: Array<{
    id: string;
    external_post_id: string;
    post_text_excerpt: string | null;
    impressions: number | null;
    likes: number | null;
    replies: number | null;
    reposts: number | null;
    bookmarks: number | null;
    url_link_clicks: number | null;
    user_profile_clicks: number | null;
    metric_scope: string;
    authorized_fields: string[];
  }>;
  initialTokens: Array<{
    id: string;
    name: string;
    token_prefix: string;
    scopes: string[];
    last_used_at: string | null;
    revoked_at: string | null;
    created_at: string;
  }>;
}

export function AccountDashboard({
  user,
  xaiConfigured,
  connectedAccounts,
  privateMetrics,
  initialTokens,
}: AccountDashboardProps) {
  const router = useRouter();
  const [tokens, setTokens] = useState(initialTokens);
  const [tokenName, setTokenName] = useState("");
  const [createdTokenPlaintext, setCreatedTokenPlaintext] = useState<string | null>(null);
  const [handleInput, setHandleInput] = useState("");
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);

  const handleSignOut = async () => {
    const supabase = createBrowserSupabaseClient();
    if (supabase) await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim()) return;
    const res = await fetch("/api/account/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: tokenName.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.token) {
      setTokens((prev) => [data.token, ...prev]);
      setCreatedTokenPlaintext(data.plaintextToken);
      setTokenName("");
    }
  };

  const handleRevokeToken = async (id: string) => {
    const res = await fetch(`/api/account/tokens?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setTokens((prev) =>
        prev.map((t) => (t.id === id ? { ...t, revoked_at: new Date().toISOString() } : t))
      );
    }
  };

  const handleLinkOrSyncHandle = async (params: { username?: string; accountId?: string }) => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/account/private-analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      setSyncMessage(data.note ?? data.error ?? "Sync complete.");
      if (res.ok) {
        setHandleInput("");
        router.refresh();
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleRemoveTrackedHandle = async (accountId: string) => {
    const res = await fetch(`/api/account/private-analytics?id=${encodeURIComponent(accountId)}`, {
      method: "DELETE",
    });
    if (res.ok) router.refresh();
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmEmail: deleteEmail.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDeleteStatus(data.error ?? "Account deletion failed.");
      return;
    }
    const supabase = createBrowserSupabaseClient();
    if (supabase) await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  };

  return (
    <div className="space-y-8">
      {/* Header & Quotas */}
      <div className="surface-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
            {user.display_name || user.email}
          </h1>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
            {user.email} &middot; Role: <strong className="uppercase">{user.role}</strong> &middot;
            Free Account (No Billing)
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D0D5DD] dark:border-[#344054] px-4 py-2 text-xs font-medium cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign Out
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Daily Search Quota</div>
          <div className="mt-1 text-xl font-bold">
            {user.daily_search_quota + user.research_allowance_bonus}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Daily AI Research</div>
          <div className="mt-1 text-xl font-bold">{user.daily_ai_quota}</div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Daily API / MCP Calls</div>
          <div className="mt-1 text-xl font-bold">{user.daily_api_quota}</div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085]">Referral Code</div>
          <div className="mt-1 text-xl font-bold">{user.referral_code}</div>
        </div>
      </div>

      {/* Tracked Own X Handle (Powered by xAI Grok x_search) */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[#101828] dark:text-white">
            Tracked Own X Handle &amp; Creator Benchmark
          </h2>
          <p className="text-xs text-[#475467] dark:text-[#98A2B3] mt-1">
            Link your public X handle to sync verified public post telemetry (impressions, likes,
            replies, reposts, bookmarks) via xAI Grok <code>x_search</code> into your private
            RLS-isolated workspace. Private-only X click metrics remain strictly Unavailable.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!handleInput.trim()) return;
            void handleLinkOrSyncHandle({ username: handleInput.trim() });
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={handleInput}
            onChange={(e) => setHandleInput(e.target.value)}
            placeholder="Enter your public X @handle"
            disabled={!xaiConfigured || syncing}
            className="flex-1 rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={!xaiConfigured || syncing}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl brand-gradient px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
          >
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
            Track &amp; Sync Handle
          </button>
        </form>

        {connectedAccounts.length > 0 && (
          <div className="space-y-3">
            {connectedAccounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-sm">
                    @{acc.username} ({acc.status})
                  </div>
                  <div className="text-xs text-[#667085]">
                    Source: xAI Grok <code>x_search</code> (public verified metrics)
                    {acc.last_synced_at
                      ? ` · Last synced ${new Date(acc.last_synced_at).toISOString().slice(0, 16)}Z`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleLinkOrSyncHandle({ accountId: acc.id })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    {syncing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Refresh via Grok
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveTrackedHandle(acc.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-900 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 cursor-pointer"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    Remove &amp; Purge
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {syncMessage && <p className="text-xs text-[#8A12DC] dark:text-[#F472C4]">{syncMessage}</p>}

        {privateMetrics.length > 0 && (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#E4E7EC] dark:border-[#2B3648] text-[#667085]">
                <tr>
                  <th className="py-2 pr-3">Post</th>
                  <th className="py-2 pr-3">Impressions</th>
                  <th className="py-2 pr-3">Likes</th>
                  <th className="py-2 pr-3">Replies</th>
                  <th className="py-2 pr-3">Reposts</th>
                  <th className="py-2">Bookmarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
                {privateMetrics.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 max-w-xs truncate">
                      {m.post_text_excerpt || m.external_post_id}
                    </td>
                    <td className="py-2 pr-3">{formatNullableMetric(m.impressions)}</td>
                    <td className="py-2 pr-3">{formatNullableMetric(m.likes)}</td>
                    <td className="py-2 pr-3">{formatNullableMetric(m.replies)}</td>
                    <td className="py-2 pr-3">{formatNullableMetric(m.reposts)}</td>
                    <td className="py-2">{formatNullableMetric(m.bookmarks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Scoped API & MCP Tokens */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
          <h2 className="text-lg font-bold text-[#101828] dark:text-white">
            Scoped API &amp; MCP Tokens
          </h2>
        </div>

        <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            required
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder="Token label (e.g. Claude MCP Client)"
            className="flex-1 rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl brand-gradient px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Generate Scoped Token
          </button>
        </form>

        {createdTokenPlaintext && (
          <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs space-y-1">
            <div className="font-semibold text-emerald-800 dark:text-emerald-300">
              Copy this token now — it will never be shown again:
            </div>
            <code className="block font-mono break-all select-all">{createdTokenPlaintext}</code>
          </div>
        )}

        <div className="space-y-2">
          {tokens.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] px-4 py-3 text-xs"
            >
              <div>
                <div className="font-semibold">
                  {t.name} <span className="font-mono text-[#667085]">({t.token_prefix}...)</span>
                </div>
                <div className="text-[#667085]">Scopes: {t.scopes.join(", ")}</div>
              </div>
              {t.revoked_at ? (
                <span className="text-red-500 font-medium">Revoked</span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRevokeToken(t.id)}
                  className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Self-Service Account Deletion */}
      <section className="rounded-2xl border border-red-200 dark:border-red-900/70 bg-red-50/40 dark:bg-red-950/20 p-6 space-y-3">
        <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-semibold">
          <ShieldAlert className="h-5 w-5" />
          Permanent Account Deletion
        </div>
        <p className="text-xs text-[#475467] dark:text-[#D0D5DD]">
          Permanently deletes your tracked handles, stored metric snapshots, saved searches,
          bookmarks, watchlists, API tokens, and user account.
        </p>
        <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            required
            value={deleteEmail}
            onChange={(e) => setDeleteEmail(e.target.value)}
            placeholder={`Type ${user.email} to confirm`}
            className="flex-1 rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-[#0B111E] px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete My Account
          </button>
        </form>
        {deleteStatus && <p className="text-xs text-red-600">{deleteStatus}</p>}
      </section>
    </div>
  );
}
