import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserProfile, verifyCronAuthorization } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { runAutonomousIntelligenceResearch } from "@/lib/intelligence/engine";
import type { UserBusinessContext } from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ResearchRequestSchema = z.object({
  prompt: z.string().min(3).max(1200),
  sessionId: z.string().uuid().optional().nullable(),
  businessContext: z
    .object({
      businessDescription: z.string().max(600).optional(),
      targetAudience: z.string().max(400).optional(),
      nicheInterests: z.string().max(400).optional(),
      contentObjectives: z.string().max(400).optional(),
    })
    .optional()
    .nullable(),
  forceLiveSearch: z.boolean().optional(),
  initialQueryOverride: z.string().max(160).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ResearchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a clear research question (3–1200 characters)." },
      { status: 400 }
    );
  }

  const isAuthorizedSystemCheck = verifyCronAuthorization(request);
  const user = await getCurrentUserProfile();
  const limit = user?.role === "admin" ? 500 : user ? Math.max(user.daily_ai_quota, 50) : 20;
  const quota = isAuthorizedSystemCheck
    ? { allowed: true, used: 0, remaining: 500, limit: 500 }
    : await checkAndConsumeQuota({
        subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
        quotaType: "ai_research",
        limit,
      });

  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: "Daily autonomous research allowance reached. Sign in or try again tomorrow.",
        quota,
      },
      { status: 429 }
    );
  }

  // Merge stored natural-language business profile for signed-in users
  let mergedBiz: UserBusinessContext = { ...(parsed.data.businessContext ?? {}) };
  if (user) {
    const db = createServiceRoleClient();
    if (db) {
      const { data: bp } = await db
        .from("user_business_profiles")
        .select("business_description, target_audience, niche_interests, content_objectives")
        .eq("user_id", user.id)
        .maybeSingle();
      if (bp) {
        mergedBiz = {
          businessDescription:
            mergedBiz.businessDescription || String(bp.business_description || ""),
          targetAudience: mergedBiz.targetAudience || String(bp.target_audience || ""),
          nicheInterests: mergedBiz.nicheInterests || String(bp.niche_interests || ""),
          contentObjectives: mergedBiz.contentObjectives || String(bp.content_objectives || ""),
        };
      }
    }
  }

  try {
    const result = await runAutonomousIntelligenceResearch({
      prompt: parsed.data.prompt,
      sessionId: parsed.data.sessionId ?? null,
      userId: user?.id ?? null,
      businessContext: mergedBiz,
      forceLiveSearch: parsed.data.forceLiveSearch,
      initialQueryOverride: parsed.data.initialQueryOverride,
    });

    return NextResponse.json({
      ...result,
      quota: { remaining: quota.remaining, limit: quota.limit },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Autonomous intelligence research failed.";
    const isCredits = /credits|spending limit|balance/i.test(message);
    return NextResponse.json(
      {
        error: message,
        code: isCredits ? "XAI_CREDITS_EXHAUSTED" : "INTELLIGENCE_ERROR",
      },
      { status: isCredits ? 402 : 502 }
    );
  }
}
