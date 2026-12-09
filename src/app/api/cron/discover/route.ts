import { NextResponse } from "next/server";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { scheduleAutonomousDiscoveryCycle } from "@/lib/discovery/scheduler";
import { CollectionGateBlockedError } from "@/lib/ingestion/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }
  try {
    const result = await scheduleAutonomousDiscoveryCycle();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    if (err instanceof CollectionGateBlockedError) {
      return NextResponse.json({ ok: true, paused: true, reasons: err.reasons });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Discovery scheduler failed." },
      { status: 500 }
    );
  }
}
