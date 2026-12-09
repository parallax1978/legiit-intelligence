import { isPerformanceProofForPost, isPerformanceQualification } from "@/lib/intelligence/performance-proof";
import type { PerformanceQualification } from "@/lib/intelligence/types";
import type { PostScoreRecord } from "@/lib/supabase/types";

export function indexedPerformanceQualification(
  row: Record<string, unknown>,
  username: string,
): PerformanceQualification | null {
  const provenance = row.provenance;
  if (!provenance || typeof provenance !== "object") return null;
  const { performanceQualification: qualification, citationUrl } = provenance as {
    performanceQualification?: unknown;
    citationUrl?: unknown;
  };
  const metric = (value: unknown) => value === undefined || value === null ? null : Number(value);
  if (!isPerformanceQualification(qualification) || qualification.postId !== String(row.external_id)) return null;
  const snapshot = {
    qualification,
    canonicalUrl: String(row.canonical_url ?? ""),
    citationUrl: typeof citationUrl === "string" ? citationUrl : undefined,
    authorUsername: username,
    observedAt: typeof row.latest_metrics_observed_at === "string" ? row.latest_metrics_observed_at : null,
    impressions: metric(row.latest_impressions),
    likes: metric(row.latest_likes),
    reposts: metric(row.latest_reposts),
    replies: metric(row.latest_replies),
    quotes: metric(row.latest_quotes),
    bookmarks: metric(row.latest_bookmarks),
  };
  return isPerformanceProofForPost(snapshot) ? qualification : null;
}

export function applyIndexedOutlierEvidence(
  score: PostScoreRecord | null,
  proof: PerformanceQualification | null,
): PostScoreRecord | null {
  if (!score) return null;
  const baseline = proof?.comparator;
  return {
    ...score,
    outlier_score: baseline?.multiple ?? null,
    outlier_metric_basis: baseline ? (proof?.metric === "views" ? "views" : "engagement") : "unavailable",
    outlier_comparison_mode: baseline ? "age_matched" : "insufficient_data",
    outlier_sample_size: baseline?.sampleSize ?? 0,
    outlier_confidence: baseline ? "medium" : "insufficient",
  };
}
