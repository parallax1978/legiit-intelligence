import { NextResponse } from "next/server";
import { AuthError, requireAdminUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getRuntimeCapabilities } from "@/lib/env";
import { getIndexCoverage, getSystemCollectionState } from "@/lib/search/filters";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdminUser();
    const db = createServiceRoleClient();
    const capabilities = getRuntimeCapabilities();
    const [collectionState, coverage] = await Promise.all([
      getSystemCollectionState(),
      getIndexCoverage(),
    ]);

    if (!db) {
      return NextResponse.json({
        capabilities,
        collectionState,
        coverage,
        jobsSummary: {},
        recentJobs: [],
        usageSummary: { xEstimatedUsd: 0, openaiEstimatedUsd: 0, totalRequests: 0 },
        recentUsage: [],
        discoveryQueries: [],
        featureFlags: [],
        systemSettings: [],
        deletionRequests: [],
        auditEvents: [],
        users: [],
      });
    }

    const [
      { data: jobs },
      { data: usage },
      { data: queries },
      { data: flags },
      { data: settings },
      { data: deletions },
      { data: audits },
      { data: users },
    ] = await Promise.all([
      db.from("jobs").select("*").order("created_at", { ascending: false }).limit(40),
      db
        .from("provider_usage")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("discovery_queries")
        .select("*")
        .order("yield_score", { ascending: false })
        .limit(30),
      db.from("feature_flags").select("*").order("key"),
      db.from("system_settings").select("*").order("key"),
      db
        .from("deletion_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(25),
      db
        .from("audit_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(40),
      db
        .from("user_profiles")
        .select(
          "id, email, display_name, role, daily_search_quota, daily_ai_quota, daily_api_quota, research_allowance_bonus, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const jobsSummary: Record<string, number> = {
      pending: 0,
      leased: 0,
      completed: 0,
      dead_letter: 0,
      cancelled: 0,
    };
    for (const j of jobs ?? []) {
      const st = String(j.status);
      jobsSummary[st] = (jobsSummary[st] ?? 0) + 1;
    }

    let xEstimatedUsd = 0;
    let openaiEstimatedUsd = 0;
    let totalReturned = 0;
    let totalUniqueIngested = 0;
    for (const u of usage ?? []) {
      const cost = Number(u.estimated_cost_usd ?? 0);
      if (u.provider === "x_official" || u.provider === "xai_grok") xEstimatedUsd += cost;
      if (u.provider === "openai") openaiEstimatedUsd += cost;
      totalReturned += Number(u.records_returned ?? 0);
      totalUniqueIngested += Number(u.unique_records_ingested ?? 0);
    }

    return NextResponse.json({
      capabilities,
      collectionState,
      coverage,
      jobsSummary,
      recentJobs: jobs ?? [],
      usageSummary: {
        xEstimatedUsd: Number(xEstimatedUsd.toFixed(4)),
        openaiEstimatedUsd: Number(openaiEstimatedUsd.toFixed(4)),
        totalRequests: (usage ?? []).length,
        totalReturned,
        totalUniqueIngested,
        duplicateRate:
          totalReturned > 0
            ? Number(((totalReturned - totalUniqueIngested) / totalReturned).toFixed(4))
            : 0,
      },
      recentUsage: (usage ?? []).slice(0, 25),
      discoveryQueries: queries ?? [],
      featureFlags: flags ?? [],
      systemSettings: settings ?? [],
      deletionRequests: deletions ?? [],
      auditEvents: audits ?? [],
      users: users ?? [],
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load admin overview." }, { status: 500 });
  }
}
