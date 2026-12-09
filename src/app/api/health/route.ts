import { NextResponse } from "next/server";
import { getRuntimeCapabilities } from "@/lib/env";
import { getIndexCoverage, getSystemCollectionState } from "@/lib/search/filters";

export const dynamic = "force-dynamic";

export async function GET() {
  const capabilities = getRuntimeCapabilities();
  const [collectionState, coverage] = await Promise.all([
    getSystemCollectionState(),
    getIndexCoverage(),
  ]);

  const status =
    !capabilities.supabaseConfigured || collectionState.supabaseReachable
      ? "ok"
      : "degraded";

  return NextResponse.json(
    {
      status,
      timestamp: new Date().toISOString(),
      provider: capabilities.provider,
      databaseReachable: collectionState.supabaseReachable,
      collection: {
        active: collectionState.collectionEnabled,
        emergencyStop: collectionState.emergencyStop,
        rightsVerified: collectionState.rightsVerified,
        envEnabled: capabilities.collectionEnvEnabled,
      },
      integrations: {
        supabaseConfigured: capabilities.supabaseConfigured,
        dataProviderConfigured: capabilities.dataProviderConfigured,
        xaiGrokConfigured: capabilities.xaiConfigured,
        xApiBearerConfigured: capabilities.xBearerConfigured,
        xOAuthConfigured: capabilities.xOAuthConfigured,
        openAIConfigured: capabilities.openAIConfigured,
        aiConfigured: capabilities.aiConfigured,
        emailConfigured: capabilities.emailConfigured,
        cronConfigured: capabilities.cronSecretConfigured,
      },
      coverage: {
        activePosts: coverage.active_posts,
        activeCreators: coverage.active_creators,
        postsLast24h: coverage.posts_last_24h,
        lastPostIngestedAt: coverage.last_post_ingested_at,
      },
    },
    { status: status === "ok" ? 200 : 503 }
  );
}
