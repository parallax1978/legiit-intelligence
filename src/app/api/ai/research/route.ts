import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { runGroundedResearchAssistant } from "@/lib/ai/client";
import { getTopicsCatalog } from "@/lib/search/filters";

export const maxDuration = 60;

const BodySchema = z.object({
  prompt: z.string().min(3).max(500),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please enter a research question between 3 and 500 characters." },
      { status: 400 }
    );
  }

  const user = await getCurrentUserProfile();
  const quota = await checkAndConsumeQuota({
    subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
    quotaType: "ai_research",
    limit: user ? user.daily_ai_quota + Math.floor(user.research_allowance_bonus / 5) : 5,
  });

  if (!quota.allowed) {
    return NextResponse.json(
      {
        error:
          "Daily AI research allowance reached. Sign in or invite teammates for higher free research allowances.",
        quota,
      },
      { status: 429 }
    );
  }

  try {
    const topics = await getTopicsCatalog();
    const result = await runGroundedResearchAssistant({
      prompt: parsed.data.prompt,
      availableTopicSlugs: topics.map((t) => t.slug),
    });
    return NextResponse.json({ ...result, quota });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Grounded research assistant encountered an upstream error.",
      },
      { status: 502 }
    );
  }
}
