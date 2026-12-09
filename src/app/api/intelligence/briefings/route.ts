import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getActiveHomepageBriefings } from "@/lib/intelligence/agents";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUserProfile();
  const briefings = await getActiveHomepageBriefings(user?.id ?? null);
  return NextResponse.json({ briefings });
}
