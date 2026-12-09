import Link from "next/link";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getActiveHomepageBriefings } from "@/lib/intelligence/agents";
import { executePostSearch } from "@/lib/search/filters";
import { IntelligenceWorkspace } from "@/components/intelligence/intelligence-workspace";
import { PostCard } from "@/components/posts/post-card";
import type { UserBusinessContext } from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUserProfile();
  const db = createServiceRoleClient();

  const [briefings, topPostsRes, bizProfileRow, recentSessionsRes] = await Promise.all([
    getActiveHomepageBriefings(user?.id ?? null),
    executePostSearch({
      platform: "x",
      language: "en",
      postType: "original",
      sortBy: "engagement_desc",
      limit: 6,
    }),
    user && db
      ? db
          .from("user_business_profiles")
          .select("business_description, target_audience, niche_interests, content_objectives")
          .eq("user_id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db
      ? db
          .from("research_sessions")
          .select("id, share_slug, title, turn_count, total_verified_sources, updated_at")
          .eq("is_public", true)
          .gt("total_verified_sources", 0)
          .order("updated_at", { ascending: false })
          .limit(24)
      : Promise.resolve({ data: [] }),
  ]);

  const seenTitles = new Set<string>();
  const uniqueRecentSessions = (recentSessionsRes?.data ?? []).filter((s) => {
    const norm = String(s.title ?? "").trim().toLowerCase();
    if (!norm || seenTitles.has(norm)) return false;
    seenTitles.add(norm);
    return true;
  }).slice(0, 6);

  const initialBusinessProfile: UserBusinessContext | null = bizProfileRow?.data
    ? {
        businessDescription: String(bizProfileRow.data.business_description ?? ""),
        targetAudience: String(bizProfileRow.data.target_audience ?? ""),
        nicheInterests: String(bizProfileRow.data.niche_interests ?? ""),
        contentObjectives: String(bizProfileRow.data.content_objectives ?? ""),
      }
    : null;

  return (
    <div className="space-y-4 pb-12">
      <IntelligenceWorkspace
        mode="home"
        isSignedIn={Boolean(user)}
        initialBusinessProfile={initialBusinessProfile}
        briefings={briefings}
        recentSessions={uniqueRecentSessions as never[]}
      />

      {/* Real Verified Exceptional Posts Discovered Recently (Supporting Evidence, not primary directory) */}
      {topPostsRes.items.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#101828] dark:text-white">
                Recent Exceptional Posts in Our Knowledge Base
              </h2>
              <p className="text-xs sm:text-sm text-[#475467] dark:text-[#98A2B3]">
                Verified public English X posts discovered autonomously — every post links directly
                to its original source on X.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <Link
                href="/trending"
                className="text-[#8A12DC] dark:text-[#F472C4] hover:underline"
              >
                Trending feed &rarr;
              </Link>
              <Link
                href="/search"
                className="text-[#667085] hover:text-[#101828] dark:hover:text-white"
              >
                Advanced index filters &rarr;
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {topPostsRes.items.slice(0, 6).map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
