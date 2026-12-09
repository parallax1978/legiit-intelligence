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

    const { error: deleteError } = await db.auth.admin.deleteUser(user.id);
    if (deleteError) {
      return NextResponse.json(
        { error: "Unable to delete your account. Please try again." },
        { status: 500 },
      );
    }

    const records = await Promise.all([
      db.from("deletion_requests").insert({
        request_type: "user_account_deletion",
        target_user_id: user.id,
        reason: "User self-service account deletion",
        status: "completed",
        completed_at: new Date().toISOString(),
      }),
      db.from("audit_events").insert({
        actor_type: "user",
        action: "user_account_deleted",
        target_type: "user",
        target_id: user.id,
      }),
    ]);
    if (records.some(({ error }) => error)) {
      console.error("Could not record a completed user account deletion.");
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Account deletion failed." }, { status: 500 });
  }
}
