import { NextResponse } from "next/server";
import { AuthError, requireAdminUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getRuntimeCapabilities } from "@/lib/env";
import { getIndexCoverage, getSystemCollectionState } from "@/lib/search/filters";
import {
  INTELLIGENCE_POLICY_PRESETS,
  getIntelligencePolicy,
} from "@/lib/config/intelligence-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdminUser();
    const db = createServiceRoleClient();
    const capabilities = getRuntimeCapabilities();
    const [collectionState, coverage, intelligencePolicy] = await Promise.all([
      getSystemCollectionState(),
      getIndexCoverage(),
      getIntelligencePolicy(),
    ]);

    if (!db) {
      return NextResponse.json({
        capabilities,
        collectionState,
        coverage,
        intelligencePolicy,
        policyPresets: INTELLIGENCE_POLICY_PRESETS,
        jobsSummary: {},
        recentJobs: [],
        usageSummary: { xaiSearchUsd: 0, xaiAiUsd: 0, totalXaiUsd: 0, totalRequests: 0 },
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

    let xaiSearchUsd = 0;
    let xaiAiUsd = 0;
    let totalReturned = 0;
    let totalUniqueIngested = 0;
    for (const u of usage ?? []) {
      const cost = Number(u.estimated_cost_usd ?? 0);
      const endpoint = String(u.endpoint ?? "");
      if (endpoint.includes("/v1/responses")) {
        xaiSearchUsd += cost;
      } else {
        xaiAiUsd += cost;
      }
      totalReturned += Number(u.records_returned ?? 0);
      totalUniqueIngested += Number(u.unique_records_ingested ?? 0);
    }

    return NextResponse.json({
      capabilities,
      collectionState,
      coverage,
      intelligencePolicy,
      policyPresets: INTELLIGENCE_POLICY_PRESETS,
      jobsSummary,
      recentJobs: jobs ?? [],
      usageSummary: {
        xaiSearchUsd: Number(xaiSearchUsd.toFixed(4)),
        xaiAiUsd: Number(xaiAiUsd.toFixed(4)),
        totalXaiUsd: Number((xaiSearchUsd + xaiAiUsd).toFixed(4)),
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
