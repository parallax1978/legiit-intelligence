import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { hashIpAddress } from "@/lib/crypto/tokens";

export type QuotaType =
  | "public_search"
  | "user_search"
  | "ai_research"
  | "api_request"
  | "mcp_request"
  | "creator_request"
  | "grader";

export interface QuotaCheckResult {
  allowed: boolean;
  used: number;
  remaining: number;
  limit: number;
}

// In-memory sliding fallback when Supabase is not yet connected
const memoryCounts = new Map<string, { date: string; count: number }>();

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

export async function checkAndConsumeQuota(params: {
  subjectKey: string;
  quotaType: QuotaType;
  limit: number;
  requireDatabase?: boolean;
}): Promise<QuotaCheckResult> {
  const safeLimit = Math.max(1, params.limit);
  const db = createServiceRoleClient();

  if (db) {
    const { data, error } = await db.rpc("consume_quota", {
      p_subject_key: params.subjectKey,
      p_quota_type: params.quotaType,
      p_limit: safeLimit,
    });
    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0] as { allowed: boolean; used: number; remaining: number };
      return {
        allowed: Boolean(row.allowed),
        used: Number(row.used ?? 0),
        remaining: Number(row.remaining ?? 0),
        limit: safeLimit,
      };
    }
  }

  if (params.requireDatabase) {
    throw new Error("Research quota could not be verified.");
  }

  const today = new Date().toISOString().slice(0, 10);
  const key = `${params.subjectKey}:${params.quotaType}`;
  const current = memoryCounts.get(key);
  const used = current && current.date === today ? current.count : 0;

  if (used >= safeLimit) {
    return { allowed: false, used, remaining: 0, limit: safeLimit };
  }

  memoryCounts.set(key, { date: today, count: used + 1 });
  return {
    allowed: true,
    used: used + 1,
    remaining: Math.max(0, safeLimit - (used + 1)),
    limit: safeLimit,
  };
}

export function buildPublicSubjectKey(request: Request): string {
  return `ip:${hashIpAddress(extractClientIp(request))}`;
}

export function resetMemoryQuotasForTests(): void {
  memoryCounts.clear();
}
