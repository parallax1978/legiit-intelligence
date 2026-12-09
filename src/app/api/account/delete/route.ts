import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/tokens";
import { getServerEnv } from "@/lib/env";
import { revokeXOAuthToken } from "@/lib/providers/x-official/oauth";

const DeleteSchema = z.object({
  confirmEmail: z.string().email(),
});

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const parsed = DeleteSchema.safeParse(await request.json());
    if (
      !parsed.success ||
      parsed.data.confirmEmail.toLowerCase() !== user.email.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Please confirm your exact account email address to delete your account." },
        { status: 400 }
      );
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const env = getServerEnv();

    // Revoke any connected X OAuth tokens cleanly before removing data
    const { data: accounts } = await db
      .from("connected_accounts")
      .select("id, access_token_encrypted, refresh_token_encrypted")
      .eq("user_id", user.id);

    if (accounts && env.X_CLIENT_ID && env.X_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY.length >= 32) {
      for (const acc of accounts) {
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
          // Best-effort revocation; proceed with full local erasure
        }
      }
    }

    await db.from("deletion_requests").insert({
      request_type: "user_account_deletion",
      target_user_id: user.id,
      reason: "User self-service account deletion",
      status: "completed",
      completed_at: new Date().toISOString(),
      evidence: { connected_accounts_revoked: accounts?.length ?? 0 },
    });

    await db.from("audit_events").insert({
      actor_type: "user",
      action: "user_account_deleted",
      target_type: "user",
      target_id: user.id,
    });

    // Cascade deletes user_profiles, connected_accounts, private_account_metrics, saved_searches, bookmarks, watchlists, api_tokens
    const { error: deleteErr } = await db.auth.admin.deleteUser(user.id);
    if (deleteErr) {
      return NextResponse.json(
        { error: "Unable to complete Auth user deletion." },
        { status: 500 }
      );
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Account deletion failed." }, { status: 500 });
  }
}
