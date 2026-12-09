import { NextResponse } from "next/server";
import { AuthError, authenticateScopedApiToken } from "@/lib/auth/session";
import { checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { getCreatorDetailByUsername } from "@/lib/search/details";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ username: string }> }
) {
  try {
    const token = await authenticateScopedApiToken(request, "creators:read");
    const quota = await checkAndConsumeQuota({
      subjectKey: `user:${token.userId}`,
      quotaType: "api_request",
      limit: token.dailyApiQuota,
    });
    if (!quota.allowed) {
      return NextResponse.json({ error: "Daily API quota exceeded.", quota }, { status: 429 });
    }

    const { username } = await context.params;
    const detail = await getCreatorDetailByUsername(username);
    if (!detail) {
      return NextResponse.json({ error: "Creator not found in active index." }, { status: 404 });
    }

    return NextResponse.json({
      profile: detail.profile,
      growth: detail.growth,
      grade: detail.grade,
      formatBreakdown: detail.formatBreakdown,
      topPostIds: detail.topPosts.map((p) => ({
        id: p.id,
        external_id: p.external_id,
        canonical_url: p.canonical_url,
        outlier_score: p.score?.outlier_score ?? null,
        engagement: p.latest_engagement,
        performance_qualification: p.performanceQualification ?? null,
      })),
      coverageCaveat: "Sampled English X index only; does not represent all of X.",
      quota: { remaining: quota.remaining, limit: quota.limit },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch creator details." }, { status: 500 });
  }
}
