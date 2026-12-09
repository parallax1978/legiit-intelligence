import { NextResponse } from "next/server";
import { AuthError, authenticateScopedApiToken } from "@/lib/auth/session";
import { checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { computeTopicTrend } from "@/lib/scoring/engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = await authenticateScopedApiToken(request, "trends:read");
    const quota = await checkAndConsumeQuota({
      subjectKey: `user:${token.userId}`,
      quotaType: "api_request",
      limit: token.dailyApiQuota,
    });
    if (!quota.allowed) {
      return NextResponse.json({ error: "Daily API quota exceeded.", quota }, { status: 429 });
    }

    const url = new URL(request.url);
    const windowHours = Math.max(
      1,
      Math.min(720, Number(url.searchParams.get("windowHours") ?? 24) || 24)
    );
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 25) || 25));

    const db = createServiceRoleClient();
    if (!db) {
      return NextResponse.json({ trends: [], coverageCaveat: "Database unconfigured." });
    }

    const { data } = await db.rpc("get_topic_trends", {
      p_window_hours: windowHours,
      p_limit: limit,
    });

    const trends = (Array.isArray(data) ? data : []).map((r: Record<string, unknown>) => ({
      slug: r.slug,
      name: r.name,
      category: r.category,
      currentPosts: Number(r.current_posts ?? 0),
      previousPosts: Number(r.previous_posts ?? 0),
      currentCreators: Number(r.current_creators ?? 0),
      previousCreators: Number(r.previous_creators ?? 0),
      evaluation: computeTopicTrend({
        windowHours,
        currentPosts: Number(r.current_posts ?? 0),
        previousPosts: Number(r.previous_posts ?? 0),
        currentCreators: Number(r.current_creators ?? 0),
        previousCreators: Number(r.previous_creators ?? 0),
        currentEngagement: Number(r.current_engagement ?? 0),
        previousEngagement: Number(r.previous_engagement ?? 0),
      }),
    }));

    return NextResponse.json({
      windowHours,
      trends,
      coverageCaveat: "Sampled English X index only; does not represent all of X.",
      quota: { remaining: quota.remaining, limit: quota.limit },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load topic trends." }, { status: 500 });
  }
}
