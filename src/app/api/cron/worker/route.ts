import { NextResponse } from "next/server";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { runBoundedWorkerBatch } from "@/lib/jobs/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }
  const result = await runBoundedWorkerBatch(2);
  return NextResponse.json({ ok: true, result });
}
