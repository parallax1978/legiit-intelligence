import type { Metadata } from "next";
import Link from "next/link";
import { Share2, Trophy } from "lucide-react";
import { getPublicNicheLeaderboard } from "@/lib/search/details";
import { getTopicsCatalog } from "@/lib/search/filters";
import { EmptyStatePanel } from "@/components/search/empty-state-panel";
import { formatNullableMetric } from "@/lib/utils";
import { PerformanceEvidenceList } from "@/components/intelligence/performance-evidence";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Public Niche Leaderboards",
  description:
    "Compare creators with verified standout X posts by topic.",
  alternates: { canonical: "/leaderboards" },
};

export default async function LeaderboardsPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string }>;
}) {
  const { topic } = await searchParams;
  const [leaderboard, topics] = await Promise.all([
    getPublicNicheLeaderboard(topic, 25),
    getTopicsCatalog(),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8A12DC] dark:text-[#F472C4]">
            <Trophy className="h-4 w-4" /> Public Niche Leaderboards
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
            Creators with Verified Standout Posts
          </h1>
          <p className="mt-1 text-sm text-[#475467] dark:text-[#98A2B3]">
            {leaderboard.coverageCaveat}
          </p>
        </div>

        <form method="GET" className="flex items-center gap-2">
          <select
            name="topic"
            defaultValue={topic ?? ""}
            aria-label="Filter leaderboard by topic"
            className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-3 py-2 text-sm"
          >
            <option value="">All Topics</option>
            {topics.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg brand-gradient px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Filter
          </button>
        </form>
      </div>

      {leaderboard.entries.length > 0 ? (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <thead className="bg-[#F8F9FC] dark:bg-[#0B111E] border-b border-[#E4E7EC] dark:border-[#2B3648] text-xs uppercase text-[#667085] dark:text-[#98A2B3]">
                <tr>
                  <th className="py-3 px-4">Rank</th>
                  <th className="py-3 px-4">Creator</th>
                  <th className="py-3 px-4">Followers</th>
                  <th className="py-3 px-4">Qualified Posts</th>
                  <th className="py-3 px-4">Supporting Performance</th>
                  <th className="py-3 px-4">Engagement on Qualified Posts</th>
                  <th className="py-3 px-4">Share Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#2B3648]">
                {leaderboard.entries.map((entry, idx) => (
                  <tr key={entry.profileId} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1D2939]/40">
                    <td className="py-3.5 px-4 font-bold">#{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <Link
                        href={`/creators/${encodeURIComponent(entry.username)}`}
                        className="font-semibold text-[#101828] dark:text-white hover:text-[#8A12DC] dark:hover:text-[#F472C4]"
                      >
                        {entry.displayName || `@${entry.username}`}
                      </Link>
                      <div className="text-xs text-[#667085]">@{entry.username}</div>
                    </td>
                    <td className="py-3.5 px-4">{formatNullableMetric(entry.followersCount)}</td>
                    <td className="py-3.5 px-4">{entry.indexedPostsCount}</td>
                    <td className="py-3.5 px-4 font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                      <PerformanceEvidenceList sources={[{ href: entry.bestPost.url, author: entry.username, performance: entry.bestPost.proof }]} />
                    </td>
                    <td className="py-3.5 px-4">{formatNullableMetric(entry.totalEngagement)}</td>
                    <td className="py-3.5 px-4">
                      <a
                        href={`/api/cards/creator/${encodeURIComponent(entry.username)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#475467] dark:text-[#D0D5DD] hover:underline"
                      >
                        <Share2 className="h-3.5 w-3.5" /> Card
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyStatePanel
          reason="pending_collection"
          message="No creator in this topic has a qualifying indexed post yet."
        />
      )}
    </div>
  );
}
