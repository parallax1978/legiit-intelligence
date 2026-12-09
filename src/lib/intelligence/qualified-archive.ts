import "server-only";
import type { CandidateSourcePost, PerformanceQualification } from "@/lib/intelligence/types";
import { indexedPerformanceQualification } from "@/lib/search/performance";
import { createServiceRoleClient } from "@/lib/supabase/server";

const HOUR_MS = 3_600_000;
const MAX_CANDIDATES = 8;

interface ArchivedQualifiedCandidate {
  candidate: CandidateSourcePost;
  proof: Extract<PerformanceQualification, { method: "absolute_threshold" }>;
}

const observedCount = (value: unknown): number | null => {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
};

/** Load verified snapshots for topical research reuse or the public homepage. */
export async function loadRecentlyQualifiedArchive({
  global = false,
  keywords,
  windowStart,
  excludeIds,
  now = Date.now(),
}: ({
  keywords: string[];
  global?: false;
} | {
  keywords?: never;
  global: true;
}) & {
  windowStart: string;
  excludeIds?: ReadonlySet<string>;
  now?: number;
}): Promise<ArchivedQualifiedCandidate[]> {
  const db = createServiceRoleClient();
  const oldestPublication = Date.parse(windowStart);
  if (!db || !Number.isFinite(now) || !Number.isFinite(oldestPublication) || oldestPublication > now) return [];

  const terms = global ? [null] : [...new Set(
    (keywords ?? []).map((keyword) => keyword.trim()).filter((keyword) => keyword.length >= 2)
  )].slice(0, 3);
  const cutoff = now - (global ? 24 : 2) * HOUR_MS;
  const latest = new Date(now).toISOString();
  const searches = await Promise.all(terms.map((term) => {
    const query = db.from("posts")
      .select(`
        external_id, canonical_url, text, published_at, content_format, post_type, language, deletion_state,
        latest_impressions, latest_likes, latest_replies, latest_reposts, latest_quotes,
        latest_bookmarks, latest_engagement, latest_metrics_observed_at, provenance,
        profiles!inner(username, display_name, bio, deletion_state, is_protected), platforms!inner(slug)
      `)
      .eq("platforms.slug", "x")
      .eq("deletion_state", "active")
      .eq("profiles.deletion_state", "active")
      .eq("profiles.is_protected", false)
      .eq("language", "en")
      .eq("provenance->>provider", "xai_grok")
      .eq("provenance->performanceQualification->>method", "absolute_threshold")
      .gte("published_at", windowStart)
      .lte("published_at", latest)
      .gte("latest_metrics_observed_at", new Date(cutoff).toISOString())
      .lte("latest_metrics_observed_at", latest)
      .order("latest_metrics_observed_at", { ascending: false });
    if (term !== null) query.textSearch("search_vector", term, { type: "websearch", config: "english" });
    return query.limit(MAX_CANDIDATES);
  }));

  const candidates = new Map<string, ArchivedQualifiedCandidate>();
  for (const [index, result] of searches.entries()) {
    if (result.error) continue;
    for (const row of result.data ?? []) {
      const platform = Array.isArray(row.platforms) ? row.platforms[0] : row.platforms;
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      const externalId = String(row.external_id);
      if (candidates.has(externalId) || excludeIds?.has(externalId) ||
          platform?.slug !== "x" || row.deletion_state !== "active" || row.language !== "en" ||
          row.provenance?.provider !== "xai_grok" || typeof row.text !== "string" || !row.text.trim() ||
          profile?.deletion_state !== "active" || profile.is_protected !== false ||
          typeof profile.username !== "string") continue;

      const proof = indexedPerformanceQualification(row, profile.username);
      const published = Date.parse(row.published_at);
      if (proof?.method !== "absolute_threshold" || !Number.isFinite(published) ||
          published < oldestPublication || published > now) continue;
      const observed = Date.parse(proof.observedAt);
      if (observed < cutoff || observed > now || observed < published) continue;

      candidates.set(externalId, {
        candidate: {
          externalId,
          canonicalUrl: row.canonical_url,
          citationUrl: row.provenance.citationUrl,
          authorUsername: profile.username,
          authorDisplayName: profile.display_name ?? null,
          authorBio: profile.bio ?? null,
          authorFollowersCount: proof.followers,
          text: row.text,
          publishedAt: row.published_at,
          contentFormat: row.content_format,
          postType: row.post_type,
          impressions: observedCount(row.latest_impressions),
          likes: observedCount(row.latest_likes),
          replies: observedCount(row.latest_replies),
          reposts: observedCount(row.latest_reposts),
          quotes: observedCount(row.latest_quotes),
          bookmarks: observedCount(row.latest_bookmarks),
          engagementTotal: observedCount(row.latest_engagement),
          outlierScore: null,
          metricsObservedAt: proof.observedAt,
          origin: "database_reused",
          queryOrigin: terms[index] ?? "recent qualified snapshot",
        },
        proof,
      });
      if (candidates.size >= MAX_CANDIDATES) return [...candidates.values()];
    }
  }
  return [...candidates.values()];
}
