import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAdminUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { runBoundedWorkerBatch } from "@/lib/jobs/worker";
import { scheduleAutonomousDiscoveryCycle } from "@/lib/discovery/scheduler";
import { assertCollectionAllowed, recordProviderUsage } from "@/lib/ingestion/pipeline";
import { IntelligencePolicySchema } from "@/lib/config/intelligence-policy";

const AdminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_emergency_stop"),
    enabled: z.boolean(),
    reason: z.string().max(240).optional(),
  }),
  z.object({
    action: z.literal("set_collection_enabled"),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("set_rights_verified"),
    verified: z.boolean(),
    notes: z.string().max(400).optional(),
  }),
  z.object({
    action: z.literal("update_collection_policy"),
    concurrency: z.number().int().min(1).max(10),
    maxJobsPerCron: z.number().int().min(1).max(20),
    freshRefreshMinutes: z.number().int().min(15).max(1440),
    retentionDays: z.number().int().min(7).max(730),
  }),
  z.object({
    action: z.literal("update_intelligence_policy"),
    policy: IntelligencePolicySchema,
  }),
  z.object({
    action: z.literal("toggle_feature_flag"),
    key: z.string().min(1).max(80),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("update_user_quota"),
    userId: z.string().uuid(),
    dailySearchQuota: z.number().int().min(10).max(10000),
    dailyAiQuota: z.number().int().min(0).max(2000),
    dailyApiQuota: z.number().int().min(0).max(50000),
  }),
  z.object({
    action: z.literal("retry_job"),
    jobId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("propagate_deletion"),
    targetType: z.enum(["post", "profile"]),
    externalId: z.string().min(1).max(64),
    reason: z.string().min(3).max(240),
  }),
  z.object({
    action: z.literal("trigger_discovery"),
  }),
  z.object({
    action: z.literal("run_intelligence_agent"),
  }),
  z.object({
    action: z.literal("run_smoke_test"),
  }),
  z.object({
    action: z.literal("trigger_worker"),
  }),
]);

export async function POST(request: Request) {
  try {
    const admin = await requireAdminUser();
    const parsed = AdminActionSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid admin action payload.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const data = parsed.data;
    const nowIso = new Date().toISOString();

    switch (data.action) {
      case "toggle_emergency_stop": {
        await db.from("system_settings").upsert({
          key: "emergency_stop",
          value: {
            enabled: data.enabled,
            reason: data.reason ?? null,
            triggered_at: data.enabled ? nowIso : null,
          },
          updated_by: admin.id,
          updated_at: nowIso,
        });
        if (data.enabled) {
          await db.from("system_settings").upsert({
            key: "collection_enabled",
            value: { enabled: false, reason: "Halted by Emergency Stop." },
            updated_by: admin.id,
            updated_at: nowIso,
          });
        }
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: data.enabled ? "emergency_stop_activated" : "emergency_stop_cleared",
          target_type: "system_settings",
          target_id: "emergency_stop",
          metadata: { reason: data.reason ?? null },
        });
        return NextResponse.json({ ok: true, emergencyStop: data.enabled });
      }

      case "set_collection_enabled": {
        await db.from("system_settings").upsert({
          key: "collection_enabled",
          value: { enabled: data.enabled, updated_at: nowIso },
          updated_by: admin.id,
          updated_at: nowIso,
        });
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: data.enabled ? "collection_enabled" : "collection_disabled",
          target_type: "system_settings",
          target_id: "collection_enabled",
        });
        return NextResponse.json({ ok: true, collectionEnabled: data.enabled });
      }

      case "set_rights_verified": {
        await db.from("system_settings").upsert({
          key: "rights_verified",
          value: {
            verified: data.verified,
            verified_at: data.verified ? nowIso : null,
            notes: data.notes ?? "",
          },
          updated_by: admin.id,
          updated_at: nowIso,
        });
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "rights_verification_updated",
          target_type: "system_settings",
          target_id: "rights_verified",
          metadata: { verified: data.verified, notes: data.notes ?? "" },
        });
        return NextResponse.json({ ok: true, rightsVerified: data.verified });
      }

      case "update_collection_policy": {
        await db.from("system_settings").upsert({
          key: "collection_policy",
          value: {
            concurrency: data.concurrency,
            max_jobs_per_cron: data.maxJobsPerCron,
            fresh_refresh_minutes: data.freshRefreshMinutes,
            retention_days: data.retentionDays,
            exploration_ratio: 0.2,
            max_results_per_search: 8,
          },
          updated_by: admin.id,
          updated_at: nowIso,
        });
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "collection_policy_updated",
          target_type: "system_settings",
          target_id: "collection_policy",
          metadata: data,
        });
        return NextResponse.json({ ok: true });
      }

      case "update_intelligence_policy": {
        await Promise.all([
          db.from("system_settings").upsert({
            key: "intelligence_policy",
            value: data.policy,
            updated_by: admin.id,
            updated_at: nowIso,
          }),
          db.from("system_settings").upsert({
            key: "collection_policy",
            value: {
              concurrency: 2,
              max_jobs_per_cron: data.policy.maxJobsPerCron,
              fresh_refresh_minutes: data.policy.freshRefreshMinutes,
              retention_days: 90,
              exploration_ratio: 0.2,
              max_results_per_search: data.policy.maxResultsPerSearch,
            },
            updated_by: admin.id,
            updated_at: nowIso,
          }),
        ]);
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "intelligence_policy_updated",
          target_type: "system_settings",
          target_id: "intelligence_policy",
          metadata: data.policy,
        });
        return NextResponse.json({ ok: true, policy: data.policy });
      }

      case "toggle_feature_flag": {
        // Prevent enabling deferred platform integrations silently without adapter implementation
        if (
          data.enabled &&
          [
            "platform_facebook_enabled",
            "platform_instagram_enabled",
            "platform_tiktok_enabled",
            "platform_youtube_enabled",
          ].includes(data.key)
        ) {
          return NextResponse.json(
            { error: "Deferred platform adapters are In Development and cannot be enabled at launch." },
            { status: 400 }
          );
        }
        await db
          .from("feature_flags")
          .update({ enabled: data.enabled, updated_by: admin.id, updated_at: nowIso })
          .eq("key", data.key);
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "feature_flag_updated",
          target_type: "feature_flag",
          target_id: data.key,
          metadata: { enabled: data.enabled },
        });
        return NextResponse.json({ ok: true });
      }

      case "update_user_quota": {
        await db
          .from("user_profiles")
          .update({
            daily_search_quota: data.dailySearchQuota,
            daily_ai_quota: data.dailyAiQuota,
            daily_api_quota: data.dailyApiQuota,
          })
          .eq("id", data.userId);
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "user_quota_updated",
          target_type: "user_profile",
          target_id: data.userId,
          metadata: data,
        });
        return NextResponse.json({ ok: true });
      }

      case "retry_job": {
        await db
          .from("jobs")
          .update({
            status: "pending",
            attempts: 0,
            run_after: nowIso,
            last_error: null,
            updated_at: nowIso,
          })
          .eq("id", data.jobId);
        return NextResponse.json({ ok: true });
      }

      case "propagate_deletion": {
        const rpcName =
          data.targetType === "post"
            ? "propagate_post_tombstone"
            : "propagate_profile_tombstone";
        const { data: rpcRes, error } = await db.rpc(rpcName, {
          p_platform_slug: "x",
          p_external_id: data.externalId,
          p_reason: data.reason,
          p_actor_user_id: admin.id,
        });
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 500 });
        }

        await db.from("deletion_requests").insert({
          request_type:
            data.targetType === "post" ? "post_tombstone" : "profile_tombstone",
          target_external_id: data.externalId,
          reason: data.reason,
          status: "completed",
          requested_by: admin.id,
          completed_at: nowIso,
          evidence: { rpc_result: rpcRes },
        });

        return NextResponse.json({ ok: true, result: rpcRes });
      }

      case "trigger_discovery": {
        const scheduled = await scheduleAutonomousDiscoveryCycle({ force: true });
        await db.from("audit_events").insert({
          actor_user_id: admin.id,
          actor_type: "admin",
          action: "discovery_cycle_triggered",
          target_type: "jobs",
          metadata: scheduled,
        });
        return NextResponse.json({ ok: true, scheduled });
      }

      case "run_intelligence_agent": {
        const { runAutonomousAgentCycle } = await import("@/lib/intelligence/agents");
        const agentRes = await runAutonomousAgentCycle(undefined, { force: true });
        return NextResponse.json({ ok: true, agent: agentRes });
      }

      case "run_smoke_test": {
        await assertCollectionAllowed();
        const provider = getSocialDataProvider("x");
        const result = await provider.searchPosts("SEO content marketing case study", {
          maxResults: 6,
          maxTurns: 1,
        });
        await recordProviderUsage(result.usage, {
          uniqueRecordsIngested: 0,
          userId: admin.id,
          agentType: "admin_smoke_test",
        });
        return NextResponse.json({
          ok: true,
          smokeTest: {
            provider: provider.providerKey,
            usableEnglishPosts: result.posts.length,
            profilesDiscovered: result.profiles.length,
            filteredNonEnglish: result.filteredNonEnglishCount,
            latencyMs: result.usage.latencyMs,
            actualCostUsd: result.usage.actualCostUsd ?? null,
            estimatedCostUsd: result.usage.estimatedCostUsd,
            costSource: result.usage.costSource ?? "estimated",
            missingImpressions: result.posts.filter((p) => p.metrics.impressions === null).length,
          },
        });
      }

      case "trigger_worker": {
        const batch = await runBoundedWorkerBatch(3);
        return NextResponse.json({ ok: true, batch });
      }
    }
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Admin action failed." },
      { status: 400 }
    );
  }
}
