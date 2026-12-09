import { NextResponse } from "next/server";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ ok: false, error: "Database unconfigured." }, { status: 503 });

  const dedupeKey = `alert_dispatch:${new Date().toISOString().slice(0, 10)}`;
  await db.from("jobs").insert({
    job_type: "alert_dispatch",
    dedupe_key: dedupeKey,
    priority: 40,
    payload: {},
  });

  return NextResponse.json({ ok: true, enqueued: dedupeKey });
}
