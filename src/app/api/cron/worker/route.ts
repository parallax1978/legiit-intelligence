import { NextResponse } from "next/server";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { runBoundedWorkerBatch } from "@/lib/jobs/worker";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }
  const result = await runBoundedWorkerBatch(5);
  return NextResponse.json({ ok: true, result });
}
