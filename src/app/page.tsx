import Link from "next/link";
import { ArrowRight, BarChart3, Compass, Search, Sparkles, Users } from "lucide-react";
import {
  executePostSearch,
  getIndexCoverage,
  getPlatformRoadmap,
  getTopicsCatalog,
} from "@/lib/search/filters";
import { PostCard } from "@/components/posts/post-card";
import { EmptyStatePanel } from "@/components/search/empty-state-panel";
import { formatNullableMetric, formatRelativeTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [coverage, trending, topics, platforms] = await Promise.all([
    getIndexCoverage(),
    executePostSearch({ sortBy: "outlier_desc", limit: 6 }),
    getTopicsCatalog(),
    getPlatformRoadmap(),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-14">
      {/* Search-first Hero */}
      <section className="max-w-4xl mx-auto text-center space-y-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3.5 py-1.5 text-xs font-medium text-[#475467] dark:text-[#D0D5DD]">
          <span className="h-2 w-2 rounded-full brand-gradient" />
          Real-Time X Intelligence (xAI Grok) &middot; English Public Research &middot; Free Launch
        </div>

        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#101828] dark:text-white leading-[1.12]">
          Search real X posts and discover breakout creators before everyone else.
        </h1>

        <p className="text-base sm:text-lg text-[#475467] dark:text-[#D0D5DD] max-w-2xl mx-auto leading-relaxed">
          Query individual English posts across 100 topics, filter by deterministic outlier
          scores and velocity, and inspect timestamped metric snapshots—without manual
          competitor lists.
        </p>

        <form
          action="/search"
          method="GET"
          className="max-w-2xl mx-auto flex flex-col sm:flex-row gap-2.5 pt-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
            <input
              id="home-search-input"
              name="q"
              type="text"
              placeholder="Search keywords, hooks, frameworks, or topics..."
              className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] pl-11 pr-4 py-3.5 text-sm text-[#101828] dark:text-white placeholder:text-[#667085] shadow-xs focus:outline-none focus:ring-2 focus:ring-[#8A12DC]"
            />
          </div>
          <button
            type="submit"
            id="home-search-submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl brand-gradient px-6 py-3.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
          >
            Search Index
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
          <span className="text-[#667085] dark:text-[#98A2B3]">Quick actions:</span>
          <Link
            href="/search?sortBy=outlier_desc"
            className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3 py-1.5 font-medium text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC]"
          >
            Top Outliers
          </Link>
          <Link
            href="/grader"
            className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3 py-1.5 font-medium text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC]"
          >
            Grade an X Username
          </Link>
          <Link
            href="/leaderboards"
            className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3 py-1.5 font-medium text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC]"
          >
            Niche Leaderboards
          </Link>
          <Link
            href="/request-creator"
            className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3 py-1.5 font-medium text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC]"
          >
            Request Creator
          </Link>
        </div>
      </section>

      {/* Live Index Coverage & Platform Status Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 surface-card rounded-2xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
          <div>
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Indexed English Posts</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableMetric(coverage.active_posts)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Discovered Creators</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableMetric(coverage.active_creators)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Last 24h Posts</div>
            <div className="mt-1 text-2xl font-bold text-[#101828] dark:text-white">
              {formatNullableMetric(coverage.posts_last_24h)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#667085] dark:text-[#98A2B3]">Last Observed</div>
            <div className="mt-1 text-sm font-semibold text-[#101828] dark:text-white pt-1.5">
              {formatRelativeTime(coverage.last_metric_observed_at)}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 surface-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#667085] dark:text-[#98A2B3]">
              Platform Coverage
            </span>
            <Link
              href="/platforms"
              className="text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
            >
              View roadmap
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {platforms.map((p) => (
              <span
                key={p.slug}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${
                  p.status === "active"
                    ? "brand-gradient text-white"
                    : "bg-[#F2F4F7] dark:bg-[#1D2939] text-[#475467] dark:text-[#98A2B3]"
                }`}
              >
                {p.name.split(" ")[0]}
                <span className="opacity-85">
                  {p.status === "active" ? "Live" : "In Development"}
                </span>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Public Trending Feed Preview */}
      <section className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#101828] dark:text-white">
              Public Trending & Outlier Feed
            </h2>
            <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
              Ranked strictly from real official X API v2 snapshots. Sampled coverage only.
            </p>
          </div>
          <Link
            href="/trending"
            className="inline-flex items-center gap-1 text-sm font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
          >
            Open Trending <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {trending.items.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {trending.items.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        ) : (
          <EmptyStatePanel
            reason={trending.emptyReason === "ok" ? "pending_collection" : trending.emptyReason}
            message={
              trending.emptyMessage ??
              "No real X posts have been ingested yet. Once the owner connects X API v2 credentials and enables collection, real posts will appear automatically."
            }
          />
        )}
      </section>

      {/* Seeded Topics Preview */}
      <section className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#101828] dark:text-white">
              Autonomous Discovery Topics
            </h2>
            <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
              100 broad English creator, marketing, AI, SaaS, and business topics tracked continuously.
            </p>
          </div>
          <Link
            href="/topics"
            className="inline-flex items-center gap-1 text-sm font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
          >
            Browse all topics <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(topics.length > 0
            ? topics.slice(0, 8)
            : [
                { slug: "ai-tools", name: "AI Tools & Workflows", category: "AI & Automation", post_count_7d: 0 },
                { slug: "seo", name: "SEO & Organic Search", category: "Marketing & Growth", post_count_7d: 0 },
                { slug: "copywriting", name: "Copywriting", category: "Marketing & Growth", post_count_7d: 0 },
                { slug: "x-growth", name: "X Growth & Strategy", category: "Creators & Social", post_count_7d: 0 },
                { slug: "saas", name: "SaaS & Cloud Software", category: "Startups & SaaS", post_count_7d: 0 },
                { slug: "agencies", name: "Agencies & Productized Services", category: "Agencies & Services", post_count_7d: 0 },
                { slug: "email-marketing", name: "Email Marketing", category: "Marketing & Growth", post_count_7d: 0 },
                { slug: "ecommerce", name: "E-Commerce & DTC", category: "Commerce & Retail", post_count_7d: 0 },
              ]
          ).map((topic) => (
            <Link
              key={topic.slug}
              href={`/topics/${encodeURIComponent(topic.slug)}`}
              className="surface-card rounded-xl p-4 hover:border-[#8A12DC] transition-colors flex flex-col justify-between gap-2"
            >
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#667085] dark:text-[#98A2B3]">
                  {topic.category}
                </div>
                <div className="mt-1 font-semibold text-sm text-[#101828] dark:text-white">
                  {topic.name}
                </div>
              </div>
              <div className="text-xs text-[#667085] dark:text-[#98A2B3] tabular-nums">
                {topic.post_count_7d > 0
                  ? `${topic.post_count_7d.toLocaleString("en-US")} posts (7d)`
                  : "Awaiting collection"}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="surface-card rounded-2xl p-6 space-y-2">
          <BarChart3 className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
          <h3 className="font-semibold text-[#101828] dark:text-white">
            Deterministic Outlier & Velocity Scoring
          </h3>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
            Every score reproduces directly from timestamped snapshots against same-author
            format baselines (minimum 10 samples). Missing metrics stay labeled Unavailable.
          </p>
        </div>
        <div className="surface-card rounded-2xl p-6 space-y-2">
          <Sparkles className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
          <h3 className="font-semibold text-[#101828] dark:text-white">
            Grounded AI Research Assistant
          </h3>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
            Ask plain-English questions translated into validated read-only database filters,
            synthesized strictly from cited real indexed X posts.
          </p>
        </div>
        <div className="surface-card rounded-2xl p-6 space-y-2">
          <div className="flex items-center gap-2 text-[#8A12DC] dark:text-[#F472C4]">
            <Compass className="h-5 w-5" />
            <Users className="h-5 w-5" />
          </div>
          <h3 className="font-semibold text-[#101828] dark:text-white">
            Discover Unknown Creators & Connect Own Account
          </h3>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
            Surface breakout voices automatically across niches, or connect your own X account
            via least-privilege OAuth 2.0 PKCE with private analytics isolated from the public index.
          </p>
        </div>
      </section>
    </div>
  );
}
