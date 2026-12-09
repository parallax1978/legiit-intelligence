import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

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

    const { data: accounts } = await db
      .from("connected_accounts")
      .select("id")
      .eq("user_id", user.id);

    await db.from("deletion_requests").insert({
      request_type: "user_account_deletion",
      target_user_id: user.id,
      reason: "User self-service account deletion",
      status: "completed",
      completed_at: new Date().toISOString(),
      evidence: { tracked_handles_purged: accounts?.length ?? 0 },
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
