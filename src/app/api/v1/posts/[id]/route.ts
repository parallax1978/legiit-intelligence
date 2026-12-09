import { NextResponse } from "next/server";
import { AuthError, authenticateScopedApiToken } from "@/lib/auth/session";
import { checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { getPostDetailById } from "@/lib/search/details";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const token = await authenticateScopedApiToken(request, "posts:read");
    const quota = await checkAndConsumeQuota({
      subjectKey: `user:${token.userId}`,
      quotaType: "api_request",
      limit: token.dailyApiQuota,
    });
    if (!quota.allowed) {
      return NextResponse.json({ error: "Daily API quota exceeded.", quota }, { status: 429 });
    }

    const { id } = await context.params;
    const detail = await getPostDetailById(id);
    if (!detail) {
      return NextResponse.json({ error: "Post not found or tombstoned." }, { status: 404 });
    }

    const db = createServiceRoleClient();
    const { data: flag } = db
      ? await db
          .from("feature_flags")
          .select("enabled")
          .eq("key", "public_redistribution_enabled")
          .maybeSingle()
      : { data: null };
    const allowHydratedText = Boolean(flag?.enabled);

    return NextResponse.json({
      post: {
        ...detail.post,
        text: allowHydratedText ? detail.post.text : null,
      },
      snapshots: detail.snapshots,
      redistribution_mode: allowHydratedText ? "hydrated" : "id_and_derived_analytics_only",
      quota: { remaining: quota.remaining, limit: quota.limit },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch post metrics." }, { status: 500 });
  }
}
