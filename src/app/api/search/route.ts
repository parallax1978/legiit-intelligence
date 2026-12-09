import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import {
  buildPublicSubjectKey,
  checkAndConsumeQuota,
} from "@/lib/quotas/limiter";
import { executePostSearch } from "@/lib/search/filters";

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

  return NextResponse.json({
    ...result,
    backfillStatus: rawParams.queueLive === "true" ? "disabled_by_flag" : null,
    quota: {
      remaining: quota.remaining,
      limit: quota.limit,
    },
  });
}
