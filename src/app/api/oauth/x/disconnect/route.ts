import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { decryptSecret } from "@/lib/crypto/tokens";
import { getServerEnv } from "@/lib/env";
import { revokeXOAuthToken } from "@/lib/providers/x-official/oauth";
import { createServiceRoleClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = (await request.json().catch(() => ({}))) as { accountId?: string };
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const query = db
      .from("connected_accounts")
      .select("id, external_user_id, access_token_encrypted, refresh_token_encrypted")
      .eq("user_id", user.id);

    if (body.accountId) {
      query.eq("id", body.accountId);
    }

    const { data: accounts } = await query;
    const env = getServerEnv();

    for (const acc of accounts ?? []) {
      if (env.X_CLIENT_ID && env.X_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY.length >= 32) {
        try {
          const accessToken = decryptSecret(
            String(acc.access_token_encrypted),
            env.TOKEN_ENCRYPTION_KEY
          );
          await revokeXOAuthToken({
            token: accessToken,
            tokenTypeHint: "access_token",
            clientId: env.X_CLIENT_ID,
            clientSecret: env.X_CLIENT_SECRET,
          });
          if (acc.refresh_token_encrypted) {
            const refreshToken = decryptSecret(
              String(acc.refresh_token_encrypted),
              env.TOKEN_ENCRYPTION_KEY
            );
            await revokeXOAuthToken({
              token: refreshToken,
              tokenTypeHint: "refresh_token",
              clientId: env.X_CLIENT_ID,
              clientSecret: env.X_CLIENT_SECRET,
            });
          }
        } catch {
          // Proceed with local removal even if upstream token already expired
        }
      }

      // Delete private analytics strictly isolated for this account, then delete account row
      await db
        .from("private_account_metrics")
        .delete()
        .eq("connected_account_id", acc.id)
        .eq("user_id", user.id);
      await db
        .from("connected_accounts")
        .delete()
        .eq("id", acc.id)
        .eq("user_id", user.id);

      await db.from("audit_events").insert({
        actor_user_id: user.id,
        actor_type: "user",
        action: "x_oauth_disconnected_and_purged",
        target_type: "connected_account",
        target_id: String(acc.external_user_id),
      });
    }

    return NextResponse.json({ disconnected: true, count: accounts?.length ?? 0 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Disconnect failed." }, { status: 500 });
  }
}
