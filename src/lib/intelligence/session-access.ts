import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentUserProfile } from "@/lib/auth/session";
import type { RelevanceEvaluatedPost } from "@/lib/intelligence/types";

export const RESEARCH_GUEST_COOKIE = "li_research_guest";
export const RESEARCH_GUEST_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

export interface ResearchViewer {
  userId: string | null;
  guestOwnerHash: string | null;
}

export class ResearchSessionError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function getResearchViewer() {
  const [user, cookieStore] = await Promise.all([getCurrentUserProfile(), cookies()]);
  const token = cookieStore.get(RESEARCH_GUEST_COOKIE)?.value;
  const guestOwnerHash = !user && token && /^[a-f0-9]{64}$/.test(token) ? hashGuestToken(token) : null;
  return { user, viewer: { userId: user?.id ?? null, guestOwnerHash } };
}

function hashGuestToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createResearchGuest() {
  const token = randomBytes(32).toString("hex");
  return { token, guestOwnerHash: hashGuestToken(token) };
}

export function researchOwnerFilter(viewer: ResearchViewer) {
  if (viewer.userId) return `user_id.eq.${viewer.userId}`;
  if (viewer.guestOwnerHash) {
    return `and(user_id.is.null,guest_owner_hash.eq.${viewer.guestOwnerHash})`;
  }
  return null;
}

export async function filterActiveResearchSources(
  db: SupabaseClient,
  sources: RelevanceEvaluatedPost[]
) {
  if (sources.length === 0) return [];

  const { data, error } = await db
    .from("posts")
    .select("canonical_url")
    .eq("deletion_state", "active")
    .in("external_id", sources.map((source) => source.externalId));
  if (error) throw new ResearchSessionError("Unable to check research sources.", 503);

  const activeUrls = new Set((data ?? []).map((post) => post.canonical_url));
  return sources.filter((source) => activeUrls.has(source.canonicalUrl));
}

export const PRIVATE_RESEARCH_HEADERS = { "Cache-Control": "private, no-store" };
