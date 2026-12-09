import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Share2 } from "lucide-react";
import { getCreatorDetailByUsername } from "@/lib/search/details";
import { PostCard } from "@/components/posts/post-card";
import {
  formatNullableMetric,
  formatNullablePercent,
  isSafeCanonicalXUrl,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const detail = await getCreatorDetailByUsername(username);
  if (!detail) {
    return { title: "Creator Not Found", robots: { index: false, follow: true } };
  }
  const substantive = detail.topPosts.length >= 3;
  return {
    title: `@${detail.profile.username} — X Creator Intelligence Report`,
    description:
      detail.profile.bio?.slice(0, 155) ??
      `Indexed English X performance report and qualified standout posts for @${detail.profile.username}.`,
    alternates: { canonical: `/creators/${detail.profile.username}` },
    robots: substantive ? { index: true, follow: true } : { index: false, follow: true },
  };
}

export default async function CreatorDetailPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const detail = await getCreatorDetailByUsername(username);
  if (!detail) notFound();

  const safeProfileUrl = isSafeCanonicalXUrl(detail.profile.canonical_url)
    ? detail.profile.canonical_url
    : "https://x.com";

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="surface-card rounded-2xl p-6 flex flex-col md:flex-row md:items-start justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center flex-wrap gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
              {detail.profile.display_name || `@${detail.profile.username}`}
            </h1>
            <span className="text-sm text-[#667085] dark:text-[#98A2B3]">
              @{detail.profile.username}
            </span>
          </div>
          {detail.profile.bio && (
            <p className="text-sm text-[#475467] dark:text-[#D0D5DD] leading-relaxed">
              {detail.profile.bio}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs">
            <a
              href={safeProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
            >
              View @${detail.profile.username} on X
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={`/api/cards/creator/${encodeURIComponent(detail.profile.username)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#344054] dark:text-[#D0D5DD] hover:underline"
            >
              <Share2 className="h-3.5 w-3.5" />
              Shareable Achievement Card (SVG)
            </a>
          </div>
        </div>

        <div className="rounded-2xl brand-gradient p-5 text-white text-center min-w-[160px] shrink-0">
          <div className="text-xs uppercase tracking-wider opacity-90">Creator Grade</div>
          <div className="mt-1 text-4xl font-bold tabular-nums">
            {detail.grade.overallGrade ?? "Pending"}
          </div>
          <div className="mt-1 text-xs opacity-90">
            {detail.grade.samplePostCount} indexed posts
          </div>
        </div>
      </div>

      {/* Metrics & Growth Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 tabular-nums">
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Followers</div>
          <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            {formatNullableMetric(detail.profile.followers_count)}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Follower Growth</div>
          <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            {detail.growth.status === "available"
              ? `${detail.growth.absoluteDelta! >= 0 ? "+" : ""}${detail.growth.absoluteDelta?.toLocaleString("en-US")}`
              : "Insufficient snapshots"}
          </div>
          {detail.growth.followersPerDay !== null && (
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
              {detail.growth.followersPerDay}/day across {detail.growth.elapsedDays}d
            </div>
          )}
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Median Engagement</div>
          <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            {formatNullableMetric(detail.grade.medianEngagement)}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Avg Engagement Rate</div>
          <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            {formatNullablePercent(detail.grade.avgEngagementRate)}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Qualified Examples</div>
          <div className="mt-1 text-xl font-bold text-[#101828] dark:text-white">
            {formatNullableMetric(detail.topPosts.length)}
          </div>
        </div>
      </div>

      {/* Format Breakdown */}
      {detail.formatBreakdown.length > 0 && (
        <div className="surface-card rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#101828] dark:text-white">
            Indexed Format Breakdown
          </h2>
          <div className="flex flex-wrap gap-2">
            {detail.formatBreakdown.map((item) => (
              <span
                key={item.format}
                className="rounded-lg bg-[#F2F4F7] dark:bg-[#1D2939] px-3 py-1.5 text-xs font-medium text-[#344054] dark:text-[#D0D5DD] tabular-nums"
              >
                {item.format}: {item.count}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Qualified posts */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
            Verified Standout Posts by @{detail.profile.username}
          </h2>
          <Link
            href={`/search?author=${encodeURIComponent(detail.profile.username)}`}
            className="text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
          >
            Filter all in Search &rarr;
          </Link>
        </div>

        {detail.topPosts.length ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {detail.topPosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#475467] dark:text-[#98A2B3]">No indexed posts from this creator met the performance requirements.</p>
        )}
      </section>
    </div>
  );
}
