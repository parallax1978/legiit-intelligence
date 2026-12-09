import "server-only";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import type { UserProfileRecord } from "@/lib/supabase/types";
import { getAdminEmailAllowlist, getServerEnv } from "@/lib/env";
import { hashApiToken, timingSafeEqualStrings } from "@/lib/crypto/tokens";

export async function getCurrentUserProfile(): Promise<UserProfileRecord | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;

  const service = createServiceRoleClient();
  const db = service ?? supabase;
  const { data: profile } = await db
    .from("user_profiles")
    .select(
      "id, email, display_name, role, daily_search_quota, daily_ai_quota, daily_api_quota, daily_creator_request_quota, referral_code, referred_by_user_id, research_allowance_bonus, email_alerts_opt_in, created_at"
    )
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) return null;

  const allowlist = getAdminEmailAllowlist();
  const isAllowlistedAdmin =
    Boolean(user.email_confirmed_at && user.email && allowlist.has(user.email.toLowerCase()));
  const role: "user" | "admin" =
    profile.role === "admin" || isAllowlistedAdmin ? "admin" : "user";

  return {
    ...(profile as UserProfileRecord),
    email: user.email ?? "",
    role,
  };
}

export async function requireAuthenticatedUser(): Promise<UserProfileRecord> {
  const profile = await getCurrentUserProfile();
  if (!profile) {
    throw new AuthError("Authentication required.", 401);
  }
  return profile;
}

export async function requireAdminUser(): Promise<UserProfileRecord> {
  const profile = await getCurrentUserProfile();
  if (!profile) {
    throw new AuthError("Authentication required.", 401);
  }
  if (profile.role !== "admin") {
    throw new AuthError("Forbidden: administrator role required.", 403);
  }
  return profile;
}

export function verifyCronAuthorization(request: Request): boolean {
  const env = getServerEnv();
  if (!env.CRON_SECRET) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${env.CRON_SECRET}`;
  return timingSafeEqualStrings(authHeader, expected);
}

export interface AuthenticatedApiToken {
  tokenId: string;
  userId: string;
  scopes: string[];
  rateLimitPerHour: number;
  dailyApiQuota: number;
  role: "user" | "admin";
}

export async function authenticateScopedApiToken(
  request: Request,
  requiredScope: string
): Promise<AuthenticatedApiToken> {
  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new AuthError("Missing Bearer API token.", 401);
  }
  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken.startsWith("li_live_") || rawToken.length < 20) {
    throw new AuthError("Invalid API token format.", 401);
  }

  const service = createServiceRoleClient();
  if (!service) {
    throw new AuthError("Service database is not configured.", 503);
  }

  const tokenHash = hashApiToken(rawToken);
  const { data: tokenRow, error } = await service
    .from("api_tokens")
    .select(
      "id, user_id, scopes, rate_limit_per_hour, expires_at, revoked_at, user_profiles!inner(role, daily_api_quota, research_allowance_bonus)"
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !tokenRow) {
    throw new AuthError("Invalid or unknown API token.", 401);
  }
  if (tokenRow.revoked_at) {
    throw new AuthError("API token has been revoked.", 401);
  }
  if (tokenRow.expires_at && new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    throw new AuthError("API token has expired.", 401);
  }

  const scopes = Array.isArray(tokenRow.scopes) ? (tokenRow.scopes as string[]) : [];
  if (!scopes.includes(requiredScope) && !scopes.includes("*")) {
    throw new AuthError(`Token missing required scope: ${requiredScope}`, 403);
  }

  const userProfile = Array.isArray(tokenRow.user_profiles)
    ? tokenRow.user_profiles[0]
    : tokenRow.user_profiles;

  // Update last_used_at asynchronously (non-blocking)
  void service
    .from("api_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", tokenRow.id);

  return {
    tokenId: tokenRow.id as string,
    userId: tokenRow.user_id as string,
    scopes,
    rateLimitPerHour: (tokenRow.rate_limit_per_hour as number) ?? 120,
    dailyApiQuota:
      ((userProfile as { daily_api_quota?: number; research_allowance_bonus?: number } | null)
        ?.daily_api_quota ?? 500) +
      ((userProfile as { research_allowance_bonus?: number } | null)
        ?.research_allowance_bonus ?? 0),
    role:
      (userProfile as { role?: string } | null)?.role === "admin" ? "admin" : "user",
  };
}

export class AuthError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}
