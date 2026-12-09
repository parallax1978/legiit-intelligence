import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { decryptSecret, encryptSecret } from "@/lib/crypto/tokens";
import { getAppUrl, getServerEnv } from "@/lib/env";
import {
  exchangeXOAuthCode,
  fetchAuthenticatedXUser,
} from "@/lib/providers/x-official/oauth";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const appUrl = getAppUrl();
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  if (oauthError) {
    return NextResponse.redirect(
      `${appUrl}/account?oauth_error=${encodeURIComponent(oauthError)}`
    );
  }
  if (!code || !state) {
    return NextResponse.redirect(`${appUrl}/account?oauth_error=missing_code_or_state`);
  }

  const user = await getCurrentUserProfile();
  if (!user) {
    return NextResponse.redirect(`${appUrl}/auth/login?next=/account`);
  }

  const env = getServerEnv();
  const db = createServiceRoleClient();
  if (!db || !env.X_CLIENT_ID || !env.X_CLIENT_SECRET || env.TOKEN_ENCRYPTION_KEY.length < 32) {
    return NextResponse.redirect(`${appUrl}/account?oauth_error=oauth_unconfigured`);
  }

  const { data: stateRow } = await db
    .from("oauth_states")
    .select("state, user_id, code_verifier_encrypted, expires_at")
    .eq("state", state)
    .maybeSingle();

  // Single-use state validation + CSRF user binding check
  if (
    !stateRow ||
    stateRow.user_id !== user.id ||
    new Date(String(stateRow.expires_at)).getTime() <= Date.now()
  ) {
    return NextResponse.redirect(`${appUrl}/account?oauth_error=invalid_or_expired_state`);
  }

  await db.from("oauth_states").delete().eq("state", state);

  try {
    const codeVerifier = decryptSecret(
      String(stateRow.code_verifier_encrypted),
      env.TOKEN_ENCRYPTION_KEY
    );
    const redirectUri = `${appUrl}/api/oauth/x/callback`;

    const tokenRes = await exchangeXOAuthCode({
      code,
      codeVerifier,
      redirectUri,
      clientId: env.X_CLIENT_ID,
      clientSecret: env.X_CLIENT_SECRET,
    });

    const xUser = await fetchAuthenticatedXUser(tokenRes.access_token);
    const grantedScopes = tokenRes.scope.split(/\s+/).filter(Boolean);

    const { data: xPlatform } = await db
      .from("platforms")
      .select("id")
      .eq("slug", "x")
      .single();
    if (!xPlatform) throw new Error("Missing X platform row.");

    const expiresAt = new Date(
      Date.now() + Math.max(60, tokenRes.expires_in - 60) * 1000
    ).toISOString();

    await db.from("connected_accounts").upsert(
      {
        user_id: user.id,
        platform_id: xPlatform.id,
        external_user_id: xUser.id,
        username: xUser.username,
        display_name: xUser.name,
        granted_scopes: grantedScopes,
        access_token_encrypted: encryptSecret(
          tokenRes.access_token,
          env.TOKEN_ENCRYPTION_KEY
        ),
        refresh_token_encrypted: tokenRes.refresh_token
          ? encryptSecret(tokenRes.refresh_token, env.TOKEN_ENCRYPTION_KEY)
          : null,
        token_expires_at: expiresAt,
        status: "connected",
        sync_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,platform_id,external_user_id" }
    );

    await db.from("audit_events").insert({
      actor_user_id: user.id,
      actor_type: "user",
      action: "x_oauth_connected",
      target_type: "connected_account",
      target_id: xUser.id,
      metadata: { username: xUser.username, granted_scopes: grantedScopes },
    });

    return NextResponse.redirect(`${appUrl}/account?oauth_connected=1`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "token_exchange_failed";
    return NextResponse.redirect(
      `${appUrl}/account?oauth_error=${encodeURIComponent(reason.slice(0, 120))}`
    );
  }
}
