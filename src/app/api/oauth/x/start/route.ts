import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { encryptSecret, generatePkcePair } from "@/lib/crypto/tokens";
import { getAppUrl, getRuntimeCapabilities, getServerEnv } from "@/lib/env";
import { buildXOAuthAuthorizeUrl } from "@/lib/providers/x-official/oauth";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const caps = getRuntimeCapabilities();
    const env = getServerEnv();

    if (!caps.xOAuthConfigured) {
      return NextResponse.json(
        {
          available: false,
          error:
            "Official X OAuth 2.0 is not configured yet (missing X_CLIENT_ID, X_CLIENT_SECRET, or TOKEN_ENCRYPTION_KEY). Public search remains fully usable.",
        },
        { status: 503 }
      );
    }

    const db = createServiceRoleClient();
    if (!db) {
      return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
    }

    const { codeVerifier, codeChallenge, state } = generatePkcePair();
    const encryptedVerifier = encryptSecret(codeVerifier, env.TOKEN_ENCRYPTION_KEY);
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    await db.from("oauth_states").insert({
      state,
      user_id: user.id,
      platform_slug: "x",
      code_verifier_encrypted: encryptedVerifier,
      redirect_after: "/account",
      expires_at: expiresAt,
    });

    const redirectUri = `${getAppUrl()}/api/oauth/x/callback`;
    const authorizeUrl = buildXOAuthAuthorizeUrl({
      clientId: env.X_CLIENT_ID,
      redirectUri,
      state,
      codeChallenge,
    });

    return NextResponse.redirect(authorizeUrl);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.redirect(`${getAppUrl()}/auth/login?next=/account`);
    }
    return NextResponse.json(
      { error: "Unable to initiate Official X OAuth 2.0 flow." },
      { status: 500 }
    );
  }
}
