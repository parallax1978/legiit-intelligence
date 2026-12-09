import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { IntelligenceWorkspace } from "@/components/intelligence/intelligence-workspace";
import type { UserBusinessContext } from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Autonomous AI Research Workspace",
  description:
    "Ask complex questions about X trends, viral hooks, audience frustrations, and content opportunities. Powered by multi-step xAI Grok x_search.",
  alternates: { canonical: "/research" },
};

export default async function ResearchPage() {
  const user = await getCurrentUserProfile();
  const db = createServiceRoleClient();

  const [bizRow, sessionsRes] = await Promise.all([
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
          .order("updated_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] }),
  ]);

  const initialBusinessProfile: UserBusinessContext | null = bizRow?.data
    ? {
        businessDescription: String(bizRow.data.business_description ?? ""),
        targetAudience: String(bizRow.data.target_audience ?? ""),
        nicheInterests: String(bizRow.data.niche_interests ?? ""),
        contentObjectives: String(bizRow.data.content_objectives ?? ""),
      }
    : null;

  const sessions = (sessionsRes?.data ?? []) as Array<{
    id: string;
    share_slug: string;
    title: string;
    turn_count: number;
    total_verified_sources: number;
    updated_at: string;
  }>;

  return (
    <div className="space-y-8 pb-12">
      <IntelligenceWorkspace
        mode="research"
        isSignedIn={Boolean(user)}
        initialBusinessProfile={initialBusinessProfile}
        recentSessions={sessions}
      />

      {sessions.length > 0 && (
        <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-3">
          <h2 className="text-base font-bold text-[#101828] dark:text-white">
            Recent Public Intelligence Sessions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {sessions.map((s) => (
              <Link
                key={s.id}
                href={`/research/${encodeURIComponent(s.share_slug)}`}
                className="surface-card rounded-xl p-4 hover:border-[#8A12DC] transition-colors space-y-1.5"
              >
                <div className="font-semibold text-sm text-[#101828] dark:text-white line-clamp-2">
                  {s.title}
                </div>
                <div className="text-[11px] text-[#667085] tabular-nums">
                  {s.turn_count} {s.turn_count === 1 ? "turn" : "turns"} &middot;{" "}
                  {s.total_verified_sources} verified sources
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
