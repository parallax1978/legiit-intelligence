import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { decryptSecret, encryptSecret } from "@/lib/crypto/tokens";
import { getServerEnv } from "@/lib/env";
import { XOfficialProvider } from "@/lib/providers/x-official/client";
import { refreshXOAuthToken } from "@/lib/providers/x-official/oauth";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ accounts: [], metrics: [] });

    const [{ data: accounts }, { data: metrics }] = await Promise.all([
      db
        .from("connected_accounts")
        .select(
          "id, external_user_id, username, display_name, granted_scopes, status, last_synced_at, sync_error, created_at"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      db
        .from("private_account_metrics")
        .select(
          "id, connected_account_id, external_post_id, post_text_excerpt, published_at, observed_at, impressions, likes, replies, reposts, quotes, bookmarks, url_link_clicks, user_profile_clicks, metric_scope, authorized_fields"
        )
        .eq("user_id", user.id)
        .order("published_at", { ascending: false })
        .limit(50),
    ]);

    return NextResponse.json({
      accounts: accounts ?? [],
      metrics: metrics ?? [],
      isolationNotice:
        "Connected own-account metrics are strictly isolated to your account via RLS and are never added to the public search index.",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load private analytics." }, { status: 500 });
  }
}

export async function POST() {
  try {
    const user = await requireAuthenticatedUser();
    const env = getServerEnv();
    const db = createServiceRoleClient();
    if (!db || env.TOKEN_ENCRYPTION_KEY.length < 32) {
      return NextResponse.json({ error: "OAuth encryption not configured." }, { status: 503 });
    }

    const { data: account } = await db
      .from("connected_accounts")
      .select(
        "id, external_user_id, access_token_encrypted, refresh_token_encrypted, token_expires_at, status"
      )
      .eq("user_id", user.id)
      .eq("status", "connected")
      .maybeSingle();

    if (!account) {
      return NextResponse.json(
        { error: "No connected X account found. Connect your account first." },
        { status: 404 }
      );
    }

    let accessToken = decryptSecret(
      String(account.access_token_encrypted),
      env.TOKEN_ENCRYPTION_KEY
    );

    // Refresh rotated access token if expired or within 2 minutes of expiry
    const expiresAtMs = account.token_expires_at
      ? new Date(String(account.token_expires_at)).getTime()
      : 0;
    if (
      expiresAtMs <= Date.now() + 120_000 &&
      account.refresh_token_encrypted &&
      env.X_CLIENT_ID &&
      env.X_CLIENT_SECRET
    ) {
      const currentRefresh = decryptSecret(
        String(account.refresh_token_encrypted),
        env.TOKEN_ENCRYPTION_KEY
      );
      const refreshed = await refreshXOAuthToken({
        refreshToken: currentRefresh,
        clientId: env.X_CLIENT_ID,
        clientSecret: env.X_CLIENT_SECRET,
      });
      accessToken = refreshed.access_token;
      await db
        .from("connected_accounts")
        .update({
          access_token_encrypted: encryptSecret(
            refreshed.access_token,
            env.TOKEN_ENCRYPTION_KEY
          ),
          refresh_token_encrypted: refreshed.refresh_token
            ? encryptSecret(refreshed.refresh_token, env.TOKEN_ENCRYPTION_KEY)
            : account.refresh_token_encrypted,
          token_expires_at: new Date(
            Date.now() + Math.max(60, refreshed.expires_in - 60) * 1000
          ).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", account.id);
    }

    const xClient = new XOfficialProvider({
      bearerToken: env.X_BEARER_TOKEN || accessToken,
    });
    const synced = await xClient.getConnectedUserOwnAnalytics(
      accessToken,
      String(account.external_user_id),
      20
    );

    const observedAt = new Date().toISOString();
    for (const p of synced.posts) {
      await db.from("private_account_metrics").insert({
        user_id: user.id,
        connected_account_id: account.id,
        external_post_id: p.externalPostId,
        post_text_excerpt: p.textExcerpt,
        published_at: p.publishedAt,
        observed_at: observedAt,
        impressions: p.impressions,
        likes: p.likes,
        replies: p.replies,
        reposts: p.reposts,
        quotes: p.quotes,
        bookmarks: p.bookmarks,
        url_link_clicks: p.urlLinkClicks,
        user_profile_clicks: p.userProfileClicks,
        metric_scope: p.metricScope,
        authorized_fields: p.authorizedFields,
      });
    }

    await db
      .from("connected_accounts")
      .update({
        last_synced_at: observedAt,
        sync_error: null,
        updated_at: observedAt,
      })
      .eq("id", account.id);

    return NextResponse.json({
      syncedCount: synced.posts.length,
      privateFieldsAvailable: synced.privateFieldsAvailable,
      note: synced.note,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to sync connected X account metrics.",
      },
      { status: 502 }
    );
  }
}
