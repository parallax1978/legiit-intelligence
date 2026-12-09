"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  Check,
  ExternalLink,
  TrendingUp,
} from "lucide-react";
import type { IndexedPostItem } from "@/lib/supabase/types";
import {
  formatNullableMetric,
  formatNullableMultiplier,
  formatNullableRate,
  formatRelativeTime,
  isSafeCanonicalXUrl,
} from "@/lib/utils";

export function PostCard({ post }: { post: IndexedPostItem }) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const safeExternalUrl = isSafeCanonicalXUrl(post.canonical_url)
    ? post.canonical_url
    : "https://x.com";

  const handleBookmark = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/bookmarks", {
        method: saved ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: saved ? undefined : JSON.stringify({ postId: post.id }),
      });
      if (res.ok) setSaved(!saved);
    } finally {
      setSaving(false);
    }
  };

  const outlier = post.score?.outlier_score ?? null;
  const outlierMode = post.score?.outlier_comparison_mode ?? "insufficient_data";
  const outlierBasis = post.score?.outlier_metric_basis ?? "unavailable";

  return (
    <article className="surface-card rounded-xl p-5 transition-shadow hover:shadow-md flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-2">
            <Link
              href={`/creators/${encodeURIComponent(post.author.username)}`}
              className="font-semibold text-sm text-[#101828] dark:text-white hover:underline truncate"
            >
              {post.author.display_name || `@${post.author.username}`}
            </Link>
            <Link
              href={`/creators/${encodeURIComponent(post.author.username)}`}
              className="text-xs text-[#667085] dark:text-[#98A2B3] hover:underline"
            >
              @{post.author.username}
            </Link>
            <span className="text-xs text-[#667085] dark:text-[#98A2B3]">
              &middot; {formatNullableMetric(post.author.followers_count)} followers
            </span>
            <span className="text-xs text-[#667085] dark:text-[#98A2B3]">
              &middot; {formatRelativeTime(post.published_at)}
            </span>
          </div>

          <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
            <span className="inline-flex items-center rounded-md bg-[#F2F4F7] dark:bg-[#1D2939] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#475467] dark:text-[#D0D5DD]">
              {post.content_format}
            </span>
            <span className="inline-flex items-center rounded-md bg-[#F2F4F7] dark:bg-[#1D2939] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#475467] dark:text-[#D0D5DD]">
              {post.post_type}
            </span>
            {post.topics.slice(0, 3).map((topic) => (
              <Link
                key={topic.slug}
                href={`/topics/${encodeURIComponent(topic.slug)}`}
                className="inline-flex items-center rounded-md bg-[#8A12DC]/10 dark:bg-[#EB47AC]/15 px-2 py-0.5 text-[11px] font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
              >
                {topic.name}
              </Link>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {outlier !== null ? (
            <div
              className="inline-flex items-center gap-1 rounded-lg brand-gradient px-2.5 py-1 text-xs font-semibold text-white tabular-nums"
              title={`Basis: ${outlierBasis} | Mode: ${outlierMode} | Samples: ${post.score?.outlier_sample_size ?? 0}`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              {formatNullableMultiplier(outlier)}
              {outlierMode === "provisional_lifetime" && (
                <span className="opacity-85 font-normal ml-0.5">(prov.)</span>
              )}
            </div>
          ) : (
            <span
              className="inline-flex items-center rounded-lg border border-[#E4E7EC] dark:border-[#344054] px-2.5 py-1 text-xs text-[#667085] dark:text-[#98A2B3]"
              title="Requires at least 10 comparable same-author posts of the same format"
            >
              Outlier: Insufficient data
            </span>
          )}
        </div>
      </div>

      <p className="text-sm leading-relaxed text-[#101828] dark:text-[#F2F4F7] whitespace-pre-line break-words">
        {post.text}
      </p>

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 rounded-lg bg-[#F8F9FC] dark:bg-[#0B111E] p-3 text-xs tabular-nums">
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3]">Views</div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableMetric(post.latest_impressions)}
          </div>
        </div>
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3]">Engagement</div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableMetric(post.latest_engagement)}
          </div>
        </div>
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3]">Likes</div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableMetric(post.latest_likes)}
          </div>
        </div>
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3]">Reposts</div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableMetric(post.latest_reposts)}
          </div>
        </div>
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3]">Bookmarks</div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableMetric(post.latest_bookmarks)}
          </div>
        </div>
        <div>
          <div className="text-[#667085] dark:text-[#98A2B3] flex items-center gap-1">
            Velocity
            {post.score?.velocity_correction_flagged && (
              <span title="Negative metric correction detected across snapshots">
                <AlertTriangle className="h-3 w-3 text-amber-500" />
              </span>
            )}
          </div>
          <div className="font-semibold text-[#101828] dark:text-white mt-0.5">
            {formatNullableRate(post.score?.velocity_per_hour)}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 text-xs">
        <div className="text-[#667085] dark:text-[#98A2B3]">
          Observed {formatRelativeTime(post.latest_metrics_observed_at)}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={handleBookmark}
            className="inline-flex items-center gap-1 text-[#475467] dark:text-[#D0D5DD] hover:text-[#8A12DC] dark:hover:text-[#F472C4] cursor-pointer"
          >
            {saved ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
            {saved ? "Saved" : "Bookmark"}
          </button>
          <Link
            href={`/posts/${encodeURIComponent(post.id)}`}
            className="inline-flex items-center gap-1 font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
          >
            Metrics & History
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <a
            href={safeExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#475467] dark:text-[#D0D5DD] hover:text-[#101828] dark:hover:text-white"
          >
            Source on X
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}
