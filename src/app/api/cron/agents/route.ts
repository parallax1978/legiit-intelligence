import { NextResponse } from "next/server";
import { verifyCronAuthorization } from "@/lib/auth/session";
import { runAutonomousAgentCycle } from "@/lib/intelligence/agents";
import type { IntelligenceBriefingRecord } from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";
export const maxDuration = 150;

export async function GET(request: Request) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }

  const url = new URL(request.url);
  const typeParam = url.searchParams.get("type") as
    | IntelligenceBriefingRecord["briefing_type"]
    | null;
  const force = url.searchParams.get("force") === "true";

  try {
    const result = await runAutonomousAgentCycle(typeParam ?? undefined, { force });
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Agent cycle failed." },
      { status: 500 }
    );
  }
}
