import type { Metadata } from "next";
import Link from "next/link";
import { executePostSearch } from "@/lib/search/filters";
import { PostCard } from "@/components/posts/post-card";
import { EmptyStatePanel } from "@/components/search/empty-state-panel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trending English X Posts",
  description:
    "Public trending feed highlighting high-outlier, high-velocity, and top-engagement English X posts.",
  alternates: { canonical: "/trending" },
};

const TABS = [
  { key: "outlier_desc", label: "Top Outliers" },
  { key: "velocity_desc", label: "Fastest Velocity" },
  { key: "acceleration_desc", label: "Accelerating" },
  { key: "engagement_desc", label: "Most Engaged" },
  { key: "recent_desc", label: "Newest Indexed" },
] as const;

export default async function TrendingPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string }>;
}) {
  const { sort } = await searchParams;
  const activeSort = TABS.some((t) => t.key === sort) ? sort! : "outlier_desc";
  const result = await executePostSearch({ sortBy: activeSort, limit: 24 });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
            Public Trending Feed
          </h1>
          <p className="mt-1 text-sm text-[#475467] dark:text-[#98A2B3]">
            {result.coverageCaveat}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TABS.map((tab) => (
            <Link
              key={tab.key}
              href={`/trending?sort=${tab.key}`}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                activeSort === tab.key
                  ? "brand-gradient text-white"
                  : "surface-card text-[#475467] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      </div>

      {result.items.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {result.items.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}
        </div>
      ) : (
        <EmptyStatePanel
          reason={result.emptyReason === "ok" ? "pending_collection" : result.emptyReason}
          message={
            result.emptyMessage ??
            "No indexed English X posts available in the trending feed yet."
          }
        />
      )}
    </div>
  );
}
