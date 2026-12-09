import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTopicDetailBySlug } from "@/lib/search/details";
import { PostCard } from "@/components/posts/post-card";
import { EmptyStatePanel } from "@/components/search/empty-state-panel";
import { formatNullableMultiplier } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const detail = await getTopicDetailBySlug(slug);
  if (!detail) {
    return { title: "Topic Not Found", robots: { index: false, follow: true } };
  }
  const substantive = detail.topPosts.length >= 3;
  return {
    title: `${detail.topic.name} — X Topic Trends & Verified Standouts`,
    description: detail.topic.description,
    alternates: { canonical: `/topics/${detail.topic.slug}` },
    robots: substantive ? { index: true, follow: true } : { index: false, follow: true },
  };
}

export default async function TopicDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string }>;
}) {
  const { slug } = await params;
  const { window: windowParam } = await searchParams;
  const windowHours = windowParam === "168" ? 168 : 24;

  const detail = await getTopicDetailBySlug(slug, windowHours);
  if (!detail) notFound();

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#8A12DC] dark:text-[#F472C4]">
            {detail.topic.category}
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
            {detail.topic.name}
          </h1>
          <p className="mt-2 text-sm text-[#475467] dark:text-[#98A2B3] max-w-2xl">
            {detail.topic.description}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={`/topics/${encodeURIComponent(slug)}?window=24`}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              windowHours === 24
                ? "brand-gradient text-white"
                : "surface-card text-[#475467] dark:text-[#D0D5DD]"
            }`}
          >
            24h vs Prior 24h
          </Link>
          <Link
            href={`/topics/${encodeURIComponent(slug)}?window=168`}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              windowHours === 168
                ? "brand-gradient text-white"
                : "surface-card text-[#475467] dark:text-[#D0D5DD]"
            }`}
          >
            7d vs Prior 7d
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 tabular-nums">
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Unique Posts ({windowHours}h)
          </div>
          <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
            {detail.currentPostsCount}
          </div>
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Prior window: {detail.previousPostsCount}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Independent Creators
          </div>
          <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
            {detail.currentCreatorsCount}
          </div>
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Prior window: {detail.previousCreatorsCount}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Post Growth Ratio
          </div>
          <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
            {formatNullableMultiplier(detail.trend.postGrowthRatio)}
          </div>
        </div>
        <div className="surface-card rounded-xl p-4">
          <div className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Composite Trend
          </div>
          <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
            {formatNullableMultiplier(detail.trend.compositeTrendScore)}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#101828] px-4 py-3 text-xs text-[#475467] dark:text-[#98A2B3]">
        <strong>Coverage caveat:</strong> {detail.trend.coverageCaveat}
      </div>

      {detail.topPosts.length > 0 ? (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
            Verified Standouts in {detail.topic.name}
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {detail.topPosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      ) : (
        <EmptyStatePanel
          reason="insufficient_coverage"
          message={`No indexed posts in this time window met the performance requirements for ${detail.topic.name}.`}
        />
      )}
    </div>
  );
}
