import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import {
  buildPublicSubjectKey,
  checkAndConsumeQuota,
} from "@/lib/quotas/limiter";
import { executePostSearch, getSystemCollectionState } from "@/lib/search/filters";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawParams: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    rawParams[key] = value;
  });

  const user = await getCurrentUserProfile();
  const quota = await checkAndConsumeQuota({
    subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
    quotaType: user ? "user_search" : "public_search",
    limit: user
      ? user.daily_search_quota + user.research_allowance_bonus
      : 40,
  });

  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: "Daily research search quota reached. Sign in for higher free research allowances.",
        quota,
      },
      { status: 429 }
    );
  }

  const result = await executePostSearch(rawParams);

  // Optionally enqueue bounded live discovery if signed-in user requested backfill AND owner enabled both live backfill + collection
  let backfillStatus: string | null = null;
  if (
    rawParams.queueLive === "true" &&
    user &&
    result.appliedFilters.q &&
    result.appliedFilters.platform === "x" &&
    result.items.length < 5
  ) {
    const state = await getSystemCollectionState();
    const db = createServiceRoleClient();
    if (state.collectionEnabled && db) {
      const { data: flag } = await db
        .from("feature_flags")
        .select("enabled")
        .eq("key", "live_search_backfill_enabled")
        .maybeSingle();

      if (flag?.enabled) {
        const dedupeKey = `user_gap:${result.appliedFilters.q.toLowerCase()}:${new Date().toISOString().slice(0, 13)}`;
        await db.from("jobs").insert({
          job_type: "discovery_search",
          dedupe_key: dedupeKey,
          priority: 80,
          created_by: user.id,
          payload: {
            query_text: `${result.appliedFilters.q} -is:retweet lang:en`,
            max_results: 25,
          },
        });
        backfillStatus = "queued";
      } else {
        backfillStatus = "disabled_by_flag";
      }
    } else {
      backfillStatus = "collection_paused";
    }
  }

  return NextResponse.json({
    ...result,
    backfillStatus,
    quota: {
      remaining: quota.remaining,
      limit: quota.limit,
    },
  });
}
