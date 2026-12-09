import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserProfile, verifyCronAuthorization } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { generateOriginalContentFromResearch } from "@/lib/intelligence/content-generator";
import type {
  ContentOpportunity,
  RelevanceEvaluatedPost,
  UserBusinessContext,
} from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GenerateSchema = z.object({
  sessionId: z.string().uuid().optional().nullable(),
  targetPlatform: z.string().min(1).max(60).default("X"),
  contentFormat: z.string().min(1).max(80).default("Original social post"),
  count: z.number().int().min(1).max(12).default(3),
  topicFocus: z.string().max(400).optional(),
  opportunity: z
    .object({
      proposedTopic: z.string(),
      intendedAudience: z.string(),
      suggestedHook: z.string(),
      recommendedFormat: z.string(),
      whyOpportunityExists: z.string(),
      supportingResearch: z.string(),
      lifecycleStage: z.enum(["emerging", "established", "declining"]),
      supportingSourceUrls: z.array(z.string()),
    })
    .optional()
    .nullable(),
  businessContext: z
    .object({
      businessDescription: z.string().max(600).optional(),
      targetAudience: z.string().max(400).optional(),
      nicheInterests: z.string().max(400).optional(),
      contentObjectives: z.string().max(400).optional(),
    })
    .optional()
    .nullable(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  const parsed = GenerateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid content generation parameters." }, { status: 400 });
  }

  const isAuthorizedSystemCheck = verifyCronAuthorization(request);
  const user = await getCurrentUserProfile();
  const limit = user?.role === "admin" ? 500 : user ? Math.max(user.daily_ai_quota, 60) : 30;
  const quota = isAuthorizedSystemCheck
    ? { allowed: true, used: 0, remaining: 500, limit: 500 }
    : await checkAndConsumeQuota({
        subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
        quotaType: "ai_research",
        limit,
      });
  if (!quota.allowed) {
    return NextResponse.json({ error: "Daily generation allowance reached." }, { status: 429 });
  }

  let verifiedSources: RelevanceEvaluatedPost[] = [];
  let researchSummary = parsed.data.topicFocus ?? "";
  let businessContext: UserBusinessContext = { ...(parsed.data.businessContext ?? {}) };

  const db = createServiceRoleClient();
  if (db && parsed.data.sessionId) {
    const [{ data: sess }, { data: turns }] = await Promise.all([
      db
        .from("research_sessions")
        .select("latest_summary, business_context")
        .eq("id", parsed.data.sessionId)
        .maybeSingle(),
      db
        .from("research_turns")
        .select("verified_sources")
        .eq("session_id", parsed.data.sessionId)
        .order("turn_index", { ascending: false })
        .limit(3),
    ]);
    if (sess?.latest_summary) researchSummary = String(sess.latest_summary);
    if (sess?.business_context) {
      businessContext = {
        ...(sess.business_context as UserBusinessContext),
        ...businessContext,
      };
    }
    const map = new Map<string, RelevanceEvaluatedPost>();
    for (const t of turns ?? []) {
      for (const s of (t.verified_sources as RelevanceEvaluatedPost[] | null) ?? []) {
        map.set(s.externalId, s);
      }
    }
    verifiedSources = Array.from(map.values());
  }

  try {
    const out = await generateOriginalContentFromResearch({
      targetPlatform: parsed.data.targetPlatform,
      contentFormat: parsed.data.contentFormat,
      count: parsed.data.count,
      topicFocus: parsed.data.topicFocus,
      opportunity: (parsed.data.opportunity ?? null) as ContentOpportunity | null,
      businessContext,
      verifiedSources,
      researchSummary,
      userId: user?.id ?? null,
      sessionId: parsed.data.sessionId ?? null,
      agentType: "user_content_generation",
    });
    return NextResponse.json({
      ok: true,
      ...out,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Original content generation failed." },
      { status: 502 }
    );
  }
}
