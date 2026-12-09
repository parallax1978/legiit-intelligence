import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { getCreatorDetailByUsername } from "@/lib/search/details";
import { sanitizeUsername } from "@/lib/utils";
import { getRuntimeCapabilities } from "@/lib/env";
import { getSystemCollectionState } from "@/lib/search/filters";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { ingestNormalizedBatch, recordProviderUsage } from "@/lib/ingestion/pipeline";
import { generateCreatorAiAssessment } from "@/lib/ai/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const username = sanitizeUsername(url.searchParams.get("username") ?? "");
  if (!username) {
    return NextResponse.json(
      { error: "Enter a valid X username (1-15 letters, numbers, or underscores)." },
      { status: 400 }
    );
  }

  const user = await getCurrentUserProfile();
  const quota = await checkAndConsumeQuota({
    subjectKey: user ? `user:${user.id}` : buildPublicSubjectKey(request),
    quotaType: "grader",
    limit: user ? 50 : 15,
  });

  if (!quota.allowed) {
    return NextResponse.json(
      { error: "Daily username grader limit reached. Please try again tomorrow." },
      { status: 429 }
    );
  }

  let detail = await getCreatorDetailByUsername(username);
  let liveIndexedNow = false;

  // On-demand live Grok x_search lookup when handle isn't indexed yet (or has 0 posts)
  if (!detail || detail.recentPosts.length === 0) {
    const caps = getRuntimeCapabilities();
    const state = await getSystemCollectionState();
    if (
      caps.xaiConfigured &&
      caps.collectionEnvEnabled &&
      state.collectionEnabled &&
      !state.emergencyStop &&
      state.rightsVerified
    ) {
      try {
        const provider = getSocialDataProvider("x");
        const lookup = await provider.lookupProfileByUsername(username);
        await recordProviderUsage(lookup.usage, {
          uniqueRecordsIngested: lookup.profile ? 1 : 0,
          userId: user?.id ?? null,
          agentType: "user_profile_grader",
        });

        if (lookup.profile && !lookup.profile.isProtected) {
          const timeline = await provider.getUserTimeline(lookup.profile.externalId, {
            maxResults: 10,
          });
          const ingested = await ingestNormalizedBatch({
            profiles: [lookup.profile],
            posts: timeline.posts,
          });
          await recordProviderUsage(timeline.usage, {
            uniqueRecordsIngested: ingested.uniqueNewPosts,
            duplicateRecordsSkipped: ingested.duplicatePostsUpdated,
            userId: user?.id ?? null,
            agentType: "user_profile_grader",
          });
          detail = await getCreatorDetailByUsername(lookup.profile.username);
          liveIndexedNow = Boolean(detail);
        }
      } catch {
        // Fall through honestly to unindexed response; never fabricate grades
      }
    }
  }

  if (!detail) {
    return NextResponse.json({
      found: false,
      username,
      message: `@${username} was not found as a public indexed English X creator via Grok x_search. We never fabricate grades—you can queue a creator indexing request below.`,
      canRequestIndexing: true,
    });
  }

  // Generate clearly labeled qualitative Grok AI Content Assessment separate from verified metrics
  const aiAssessment = await generateCreatorAiAssessment({
    username: detail.profile.username,
    bio: detail.profile.bio,
    posts: detail.topPosts.slice(0, 8).flatMap((p) => p.performanceQualification ? [{
      text: p.text,
      canonicalUrl: p.canonical_url,
      contentFormat: p.content_format,
      performance: p.performanceQualification,
    }] : []),
  });

  return NextResponse.json({
    found: true,
    liveIndexedNow,
    dataSource: "xai_grok_x_search",
    profile: {
      username: detail.profile.username,
      displayName: detail.profile.display_name,
      bio: detail.profile.bio,
      profileImageUrl: detail.profile.profile_image_url,
      followersCount: detail.profile.followers_count,
      verifiedType: detail.profile.verified_type,
      canonicalUrl: detail.profile.canonical_url,
    },
    grade: detail.grade,
    qualifiedExampleCount: detail.topPosts.length,
    aiAssessment,
    growth: detail.growth,
    formatBreakdown: detail.formatBreakdown,
    shareableCardUrl: `/api/cards/creator/${encodeURIComponent(detail.profile.username)}`,
    creatorReportUrl: `/creators/${encodeURIComponent(detail.profile.username)}`,
  });
}
