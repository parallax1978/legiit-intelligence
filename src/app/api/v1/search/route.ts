import { NextResponse } from "next/server";
import { AuthError, authenticateScopedApiToken } from "@/lib/auth/session";
import { checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { executePostSearch } from "@/lib/search/filters";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = await authenticateScopedApiToken(request, "search:read");
    const quota = await checkAndConsumeQuota({
      subjectKey: `user:${token.userId}`,
      quotaType: "api_request",
      limit: token.dailyApiQuota,
    });
    if (!quota.allowed) {
      return NextResponse.json(
        { error: "Daily API quota exceeded.", quota },
        { status: 429 }
      );
    }

    const url = new URL(request.url);
    const params: Record<string, string> = {};
    url.searchParams.forEach((v, k) => {
      params[k] = v;
    });

    const db = createServiceRoleClient();
    const { data: flag } = db
      ? await db
          .from("feature_flags")
          .select("enabled, config")
          .eq("key", "public_redistribution_enabled")
          .maybeSingle()
      : { data: null };

    const allowHydratedText = Boolean(flag?.enabled);
    const maxItems = Number(
      (flag?.config as { max_items_per_response?: number } | null)?.max_items_per_response ?? 25
    );
    params.limit = String(Math.min(Number(params.limit ?? 20) || 20, maxItems));

    const result = await executePostSearch(params);
    const items = result.items.map((item) => ({
      id: item.id,
      external_id: item.external_id,
      canonical_url: item.canonical_url,
      author_username: item.author.username,
      published_at: item.published_at,
      content_format: item.content_format,
      post_type: item.post_type,
      language: item.language,
      text: allowHydratedText ? item.text : null,
      redistribution_mode: allowHydratedText ? "hydrated" : "id_and_derived_analytics_only",
      metrics: {
        impressions: item.latest_impressions,
        likes: item.latest_likes,
        replies: item.latest_replies,
        reposts: item.latest_reposts,
        quotes: item.latest_quotes,
        bookmarks: item.latest_bookmarks,
        engagement: item.latest_engagement,
        observed_at: item.latest_metrics_observed_at,
      },
      score: item.score,
      performance_qualification: item.performanceQualification ?? null,
      topics: item.topics,
    }));

    return NextResponse.json({
      items,
      nextCursor: result.nextCursor,
      emptyReason: result.emptyReason,
      coverageCaveat: result.coverageCaveat,
      attribution: "Public X data retrieved via xAI Grok x_search. Always link to canonical_url on x.com.",
      quota: { remaining: quota.remaining, limit: quota.limit },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "API search failed." }, { status: 500 });
  }
}
