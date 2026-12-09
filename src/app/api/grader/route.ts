import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { buildPublicSubjectKey, checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { getCreatorDetailByUsername } from "@/lib/search/details";
import { sanitizeUsername } from "@/lib/utils";

export const dynamic = "force-dynamic";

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

  const detail = await getCreatorDetailByUsername(username);
  if (!detail) {
    return NextResponse.json({
      found: false,
      username,
      message: `@${username} is not in Legiit Intelligence's indexed English X dataset yet. We never fabricate grades—submit a creator request to queue official X API v2 indexing.`,
      canRequestIndexing: true,
    });
  }

  return NextResponse.json({
    found: true,
    profile: {
      username: detail.profile.username,
      displayName: detail.profile.display_name,
      bio: detail.profile.bio,
      profileImageUrl: detail.profile.profile_image_url,
      followersCount: detail.profile.followers_count,
      canonicalUrl: detail.profile.canonical_url,
    },
    grade: detail.grade,
    growth: detail.growth,
    formatBreakdown: detail.formatBreakdown,
    shareableCardUrl: `/api/cards/creator/${encodeURIComponent(detail.profile.username)}`,
    creatorReportUrl: `/creators/${encodeURIComponent(detail.profile.username)}`,
  });
}
