import type { PerformanceQualification } from "@/lib/intelligence/types";

export type PlatformSlug = "x" | "facebook" | "instagram" | "tiktok" | "youtube";
export type PlatformStatus = "active" | "in_development";
export type ContentFormat =
  | "text"
  | "image"
  | "video"
  | "link"
  | "thread"
  | "poll"
  | "quote"
  | "other";
export type PostType = "original" | "reply" | "quote" | "repost";
export type DeletionState =
  | "active"
  | "deleted"
  | "protected"
  | "suspended"
  | "withheld"
  | "tombstoned";

export interface PlatformRecord {
  id: string;
  slug: PlatformSlug;
  name: string;
  status: PlatformStatus;
  enabled: boolean;
  adapter_key: string;
  config: Record<string, unknown>;
}

export interface ProfileRecord {
  id: string;
  platform_id: string;
  external_id: string;
  username: string;
  username_lower: string;
  display_name: string | null;
  bio: string | null;
  verified_type: string | null;
  profile_image_url: string | null;
  canonical_url: string;
  is_protected: boolean;
  deletion_state: DeletionState;
  followers_count: number | null;
  following_count: number | null;
  post_count: number | null;
  listed_count: number | null;
  account_created_at: string | null;
  last_observed_at: string;
}

export interface PostScoreRecord {
  formula_version: string;
  computed_at: string;
  engagement_total: number | null;
  engagement_rate: number | null;
  follower_efficiency: number | null;
  outlier_score: number | null;
  outlier_metric_basis: "views" | "engagement" | "unavailable";
  outlier_comparison_mode: "age_matched" | "provisional_lifetime" | "insufficient_data";
  outlier_sample_size: number;
  outlier_confidence: "high" | "medium" | "low" | "insufficient";
  velocity_per_hour: number | null;
  velocity_metric_basis: "views" | "engagement" | null;
  velocity_correction_flagged: boolean;
  acceleration_per_hour_sq: number | null;
  acceleration_correction_flagged: boolean;
  snapshot_count: number;
  missing_fields: string[];
}

export interface IndexedPostItem {
  id: string;
  external_id: string;
  text: string;
  content_format: ContentFormat;
  post_type: PostType;
  language: string;
  published_at: string;
  canonical_url: string;
  has_media: boolean;
  media_types: string[];
  latest_impressions: number | null;
  latest_likes: number | null;
  latest_replies: number | null;
  latest_reposts: number | null;
  latest_quotes: number | null;
  latest_bookmarks: number | null;
  latest_engagement: number | null;
  latest_metrics_observed_at: string | null;
  author: {
    id: string;
    external_id: string;
    username: string;
    display_name: string | null;
    profile_image_url: string | null;
    verified_type: string | null;
    followers_count: number | null;
    canonical_url: string;
  };
  score: PostScoreRecord | null;
  performanceQualification?: PerformanceQualification | null;
  topics: Array<{
    slug: string;
    name: string;
    confidence: number;
  }>;
}

export interface TopicRecord {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  seed_tier: number;
  post_count_7d: number;
  creator_count_7d: number;
  trend_score: number | null;
  coverage_note: string;
}

export interface UserProfileRecord {
  id: string;
  email: string;
  display_name: string | null;
  role: "user" | "admin";
  daily_search_quota: number;
  daily_ai_quota: number;
  daily_api_quota: number;
  daily_creator_request_quota: number;
  referral_code: string;
  referred_by_user_id: string | null;
  research_allowance_bonus: number;
  email_alerts_opt_in: boolean;
  created_at: string;
}

export interface IndexCoverageSummary {
  active_posts: number;
  active_creators: number;
  posts_last_24h: number;
  posts_last_7d: number;
  last_post_ingested_at: string | null;
  last_metric_observed_at: string | null;
}

export type EmptyStateReason =
  | "ok"
  | "no_matches"
  | "insufficient_coverage"
  | "pending_collection"
  | "provider_unconfigured"
  | "provider_failure"
  | "platform_in_development";
