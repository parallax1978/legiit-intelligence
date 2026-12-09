"use client";

import { useState } from "react";
import { Loader2, UserPlus } from "lucide-react";

export default function RequestCreatorPage() {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/creator-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), platform: "x" }),
      });
      const data = await res.json();
      setFeedback({
        ok: res.ok,
        message: data.message ?? data.error ?? "Request processed.",
      });
      if (res.ok) setUsername("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-12 space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-[#101828] dark:text-white">
          Request an X Creator
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Legiit Intelligence discovers creators automatically across 100 topics, and you can also
          request specific public English X accounts. Duplicate requests are automatically deduplicated.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-6 space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-[#101828] dark:text-white">
            X Username
          </span>
          <input
            id="request-creator-username"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@handle"
            className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-4 py-2.5 text-sm"
          />
        </label>

        <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
          Platform: <strong>X (Official API v2)</strong> &middot; Facebook, Instagram, TikTok, and
          YouTube creator requests will open once their adapters leave development.
        </div>

        <button
          type="submit"
          id="request-creator-submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
          Queue Creator Request
        </button>

        {feedback && (
          <p
            className={`text-sm ${
              feedback.ok
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {feedback.message}
          </p>
        )}
      </form>
    </div>
  );
}
