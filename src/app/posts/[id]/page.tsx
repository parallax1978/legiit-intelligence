import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { getPostDetailById } from "@/lib/search/details";
import {
  formatNullableMetric,
  formatNullableMultiplier,
  formatNullablePercent,
  formatNullableRate,
  isSafeCanonicalXUrl,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getPostDetailById(id);
  if (!detail) {
    return { title: "Post Not Found", robots: { index: false, follow: true } };
  }
  return {
    title: `@${detail.post.author.username} X Post Metrics & Outlier Analysis`,
    description: detail.post.text.slice(0, 155),
    alternates: { canonical: `/posts/${detail.post.id}` },
  };
}

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getPostDetailById(id);
  if (!detail) notFound();

  const { post, snapshots } = detail;
  const safeExternalUrl = isSafeCanonicalXUrl(post.canonical_url)
    ? post.canonical_url
    : "https://x.com";

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/search"
          className="text-sm text-[#475467] dark:text-[#98A2B3] hover:text-[#101828] dark:hover:text-white"
        >
          &larr; Back to Search
        </Link>
        <a
          href={safeExternalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg brand-gradient px-3.5 py-2 text-xs font-semibold text-white"
        >
          View Original on X
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      <article className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href={`/creators/${encodeURIComponent(post.author.username)}`}
              className="text-lg font-bold text-[#101828] dark:text-white hover:underline"
            >
              {post.author.display_name || `@${post.author.username}`}
            </Link>
            <div className="text-sm text-[#667085] dark:text-[#98A2B3]">
              @{post.author.username} &middot;{" "}
              {formatNullableMetric(post.author.followers_count)} followers &middot; Published{" "}
              {new Date(post.published_at).toUTCString()}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-md bg-[#F2F4F7] dark:bg-[#1D2939] px-2.5 py-1 font-medium uppercase">
              {post.content_format}
            </span>
            <span className="rounded-md bg-[#F2F4F7] dark:bg-[#1D2939] px-2.5 py-1 font-medium uppercase">
              {post.post_type}
            </span>
          </div>
        </div>

        <h1 className="text-base sm:text-lg leading-relaxed font-normal text-[#101828] dark:text-white whitespace-pre-line break-words">
          {post.text}
        </h1>

        {post.topics.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {post.topics.map((t) => (
              <Link
                key={t.slug}
                href={`/topics/${encodeURIComponent(t.slug)}`}
                className="rounded-md bg-[#8A12DC]/10 dark:bg-[#EB47AC]/15 px-2.5 py-1 text-xs font-medium text-[#8A12DC] dark:text-[#F472C4]"
              >
                {t.name} ({Math.round(t.confidence * 100)}%)
              </Link>
            ))}
          </div>
        )}
      </article>

      {/* Deterministic Score Breakdown */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
            Deterministic Score Breakdown
          </h2>
          <span className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Formula {post.score?.formula_version ?? "v1.0.0"} &middot; No viral probability claims
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 tabular-nums">
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Outlier Score</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableMultiplier(post.score?.outlier_score)}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
              Basis: {post.score?.outlier_metric_basis ?? "unavailable"} &middot; Mode:{" "}
              {post.score?.outlier_comparison_mode ?? "insufficient_data"} &middot; Samples:{" "}
              {post.score?.outlier_sample_size ?? 0}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Velocity</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableRate(post.score?.velocity_per_hour)}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3] flex items-center gap-1">
              Basis: {post.score?.velocity_metric_basis ?? "unavailable"}
              {post.score?.velocity_correction_flagged && (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3 w-3" /> Correction flagged
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Acceleration</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableRate(post.score?.acceleration_per_hour_sq, "/hr²")}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
              Snapshots: {post.score?.snapshot_count ?? snapshots.length}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Engagement Total</div>
            <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
              {formatNullableMetric(post.latest_engagement)}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
              likes + replies + reposts + quotes
            </div>
          </div>

          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Engagement Rate</div>
            <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
              {formatNullablePercent(post.score?.engagement_rate)}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
              engagement / views (when positive)
            </div>
          </div>

          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Follower Efficiency</div>
            <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
              {formatNullablePercent(post.score?.follower_efficiency)}
            </div>
            <div className="mt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
              engagement / followers (when positive)
            </div>
          </div>
        </div>

        {post.score?.missing_fields && post.score.missing_fields.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Missing fields reported as NULL (never coerced to 0):{" "}
            {post.score.missing_fields.join(", ")}
          </p>
        )}
      </section>

      {/* Timestamped Snapshot History */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
          Timestamped Metric Snapshots ({snapshots.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#E4E7EC] dark:border-[#2B3648] text-[#667085] dark:text-[#98A2B3]">
              <tr>
                <th className="py-2 pr-4">Observed (UTC)</th>
                <th className="py-2 pr-4">Views</th>
                <th className="py-2 pr-4">Engagement</th>
                <th className="py-2 pr-4">Likes</th>
                <th className="py-2 pr-4">Replies</th>
                <th className="py-2 pr-4">Reposts</th>
                <th className="py-2 pr-4">Quotes</th>
                <th className="py-2">Bookmarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
              {snapshots.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    {new Date(s.observed_at).toISOString().replace("T", " ").slice(0, 19)}Z
                  </td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.impressions)}</td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.engagement_total)}</td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.likes)}</td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.replies)}</td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.reposts)}</td>
                  <td className="py-2.5 pr-4">{formatNullableMetric(s.quotes)}</td>
                  <td className="py-2.5">{formatNullableMetric(s.bookmarks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
