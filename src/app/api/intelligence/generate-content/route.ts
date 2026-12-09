import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { generateOriginalContentFromResearch } from "@/lib/intelligence/content-generator";
import { isQualifiedPerformanceSource } from "@/lib/intelligence/performance-proof";
import { loadResearchHistory } from "@/lib/intelligence/research-history";
import {
  filterActiveResearchSources,
  getResearchViewer,
  PRIVATE_RESEARCH_HEADERS,
  researchOwnerFilter,
} from "@/lib/intelligence/session-access";
import type {
  AdaptiveIntelligenceReport,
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
      proposedTopic: z.string().max(220),
      intendedAudience: z.string().max(220),
      suggestedHook: z.string().max(400),
      recommendedFormat: z.string().max(100),
      whyOpportunityExists: z.string().max(800),
      supportingResearch: z.string().max(1000),
      lifecycleStage: z.enum(["emerging", "established", "declining"]),
      supportingSourceUrls: z.array(z.string().max(180)).max(12),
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
  const { user, viewer } = await getResearchViewer();
  const headers = PRIVATE_RESEARCH_HEADERS;

  let verifiedSources: RelevanceEvaluatedPost[] = [];
  let savedOpportunity: ContentOpportunity | null = null;
  let researchSummary = parsed.data.topicFocus ?? "";
  let businessContext: UserBusinessContext = { ...(parsed.data.businessContext ?? {}) };

  const db = createServiceRoleClient();
  if (!db) {
    return NextResponse.json({ error: "Drafting is temporarily unavailable." }, { status: 503, headers });
  }
  if (parsed.data.sessionId) {
    const filter = researchOwnerFilter(viewer);
    if (!filter) {
      return NextResponse.json({ error: "Research session not found." }, { status: 404, headers });
    }
    const { data: sess, error } = await db
      .from("research_sessions")
      .select("id, latest_summary, business_context, turn_count")
      .eq("id", parsed.data.sessionId)
      .or(filter)
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: "Research history is temporarily unavailable." }, { status: 503, headers });
    }
    if (!sess) {
      return NextResponse.json({ error: "Research session not found." }, { status: 404, headers });
    }
    const history = await loadResearchHistory(db, sess.id, sess.turn_count).catch(() => null);
    if (!history) {
      return NextResponse.json({ error: "Research history is temporarily unavailable." }, { status: 503, headers });
    }
    if (history.containsRemovedSources) {
      return NextResponse.json(
        { error: "Sources in this conversation were removed. Start new research before drafting." },
        { status: 409, headers }
      );
    }
    if (sess.latest_summary) researchSummary = String(sess.latest_summary);
    if (sess.business_context) {
      businessContext = {
        ...(sess.business_context as UserBusinessContext),
        ...businessContext,
      };
    }
    const map = new Map<string, RelevanceEvaluatedPost>();
    for (const t of history.turns.slice(-3)) {
      for (const s of (t.verified_sources as RelevanceEvaluatedPost[] | null) ?? []) {
        map.set(s.externalId, s);
      }
    }
    const qualifiedSources = Array.from(map.values()).filter(isQualifiedPerformanceSource);
    try {
      verifiedSources = await filterActiveResearchSources(db, qualifiedSources);
    } catch {
      return NextResponse.json({ error: "Unable to check research sources." }, { status: 503, headers });
    }

    if (parsed.data.opportunity) {
      const topic = parsed.data.opportunity.proposedTopic;
      const requestedUrls = new Set(parsed.data.opportunity.supportingSourceUrls);
      const activeUrls = new Set(verifiedSources.map((source) => source.canonicalUrl));
      savedOpportunity = history.turns.slice(-3).reverse().flatMap((turn) =>
        (turn.report as AdaptiveIntelligenceReport | null)?.contentOpportunities ?? []
      ).find((idea) =>
        idea.proposedTopic === topic &&
        idea.supportingSourceUrls.length > 0 &&
        idea.supportingSourceUrls.length === requestedUrls.size &&
        idea.supportingSourceUrls.every((url) => requestedUrls.has(url) && activeUrls.has(url))
      ) ?? null;
      if (!savedOpportunity) {
        return NextResponse.json(
          { error: "This idea needs new research with qualified performance evidence before drafting." },
          { status: 422, headers }
        );
      }
      const supportingUrls = new Set(savedOpportunity.supportingSourceUrls);
      verifiedSources = verifiedSources.filter((source) => supportingUrls.has(source.canonicalUrl));
      researchSummary = savedOpportunity.supportingResearch;
    }
  }
  if (verifiedSources.length === 0) {
    return NextResponse.json(
      { error: "Run research with qualified performance evidence before drafting." }, { status: 422, headers }
    );
  }

  const limit = user?.role === "admin" ? 500 : user?.daily_ai_quota ?? 20;
  const quota = isAuthorizedSystemCheck
    ? { allowed: true }
    : await checkAndConsumeQuota({
        subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
        quotaType: "ai_research",
        limit,
        requireDatabase: true,
      }).catch(() => null);
  if (!quota) {
    return NextResponse.json({ error: "Drafting is temporarily unavailable." }, { status: 503, headers });
  }
  if (!quota.allowed) {
    return NextResponse.json({ error: "Daily generation allowance reached." }, { status: 429, headers });
  }

  try {
    const out = await generateOriginalContentFromResearch({
      targetPlatform: parsed.data.targetPlatform,
      contentFormat: parsed.data.contentFormat,
      count: parsed.data.count,
      topicFocus: parsed.data.topicFocus,
      opportunity: savedOpportunity,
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
    }, { headers });
  } catch {
    console.error("[research] Draft generation failed");
    return NextResponse.json(
      { error: "Drafting is temporarily unavailable. Try again shortly." },
      { status: 502, headers }
    );
  }
}
