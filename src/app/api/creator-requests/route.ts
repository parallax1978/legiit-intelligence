import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { sanitizeUsername } from "@/lib/utils";
import { getSystemCollectionState } from "@/lib/search/filters";

const RequestSchema = z.object({
  username: z.string().min(1).max(30),
  platform: z
    .enum(["x", "facebook", "instagram", "tiktok", "youtube"])
    .optional()
    .default("x"),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid username or platform." }, { status: 400 });
  }

  if (parsed.data.platform !== "x") {
    return NextResponse.json(
      {
        error: `${parsed.data.platform} is currently In Development. Only X creators can be queued at launch.`,
      },
      { status: 501 }
    );
  }

  const cleanUsername = sanitizeUsername(parsed.data.username);
  if (!cleanUsername) {
    return NextResponse.json(
      { error: "Username must contain valid X handle characters." },
      { status: 400 }
    );
  }

  const user = await getCurrentUserProfile();
  const quota = await checkAndConsumeQuota({
    subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
    quotaType: "creator_request",
    limit: user ? user.daily_creator_request_quota : 3,
  });
  if (!quota.allowed) {
    return NextResponse.json(
      { error: "Daily creator request allowance reached." },
      { status: 429 }
    );
  }

  const db = createServiceRoleClient();
  if (!db) {
    return NextResponse.json(
      { error: "Database service is not configured yet." },
      { status: 503 }
    );
  }

  const { data: xPlatform } = await db
    .from("platforms")
    .select("id")
    .eq("slug", "x")
    .single();
  if (!xPlatform) {
    return NextResponse.json({ error: "Platform catalog missing X." }, { status: 500 });
  }

  // Deduplicate existing requests cleanly
  const { data: existing } = await db
    .from("creator_requests")
    .select("id, status, request_count, requested_username")
    .eq("platform_id", xPlatform.id)
    .eq("requested_username_lower", cleanUsername.toLowerCase())
    .maybeSingle();

  if (existing) {
    const nextCount = Number(existing.request_count ?? 1) + 1;
    await db
      .from("creator_requests")
      .update({ request_count: nextCount, updated_at: new Date().toISOString() })
      .eq("id", existing.id);

    return NextResponse.json({
      deduplicated: true,
      requestId: existing.id,
      username: existing.requested_username,
      status: existing.status,
      requestCount: nextCount,
      message: `@${existing.requested_username} was already requested (status: ${existing.status}). Incremented priority votes to ${nextCount}.`,
    });
  }

  const { data: created, error: insertErr } = await db
    .from("creator_requests")
    .insert({
      platform_id: xPlatform.id,
      requested_username: cleanUsername,
      requested_by_user_id: user?.id ?? null,
      status: "queued",
      request_count: 1,
    })
    .select("id, status, requested_username")
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: "Unable to queue creator request." },
      { status: 500 }
    );
  }

  // Enqueue durable job (worker checks collection gate before calling X API)
  const { data: job } = await db
    .from("jobs")
    .insert({
      job_type: "creator_request_ingest",
      dedupe_key: `creator_req:${cleanUsername.toLowerCase()}`,
      priority: 70,
      created_by: user?.id ?? null,
      payload: {
        creator_request_id: created.id,
        username: cleanUsername,
      },
    })
    .select("id")
    .maybeSingle();

  if (job?.id) {
    await db
      .from("creator_requests")
      .update({ job_id: job.id })
      .eq("id", created.id);
  }

  const state = await getSystemCollectionState();
  return NextResponse.json(
    {
      deduplicated: false,
      requestId: created.id,
      username: created.requested_username,
      status: created.status,
      collectionActive: state.collectionEnabled,
      message: state.collectionEnabled
        ? `@${cleanUsername} has been queued for official X API v2 indexing.`
        : `@${cleanUsername} has been queued and will be indexed as soon as official X collection is enabled.`,
    },
    { status: 201 }
  );
}
