-- Migration 0001: Initial schema for Legiit Intelligence
-- English-first, X-first social intelligence platform (no billing/payment tables).
-- External IDs are stored as TEXT. All timestamps are UTC TIMESTAMPTZ.
-- Missing metrics MUST be NULL, never coerced to 0.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- 1. Platforms
CREATE TABLE IF NOT EXISTS public.platforms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug IN ('x', 'facebook', 'instagram', 'tiktok', 'youtube')),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_development' CHECK (status IN ('active', 'in_development')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  adapter_key TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Profiles (public creators)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id UUID NOT NULL REFERENCES public.platforms(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  username TEXT NOT NULL,
  username_lower TEXT GENERATED ALWAYS AS (lower(username)) STORED,
  display_name TEXT,
  bio TEXT,
  verified_type TEXT,
  profile_image_url TEXT,
  canonical_url TEXT NOT NULL,
  is_protected BOOLEAN NOT NULL DEFAULT FALSE,
  deletion_state TEXT NOT NULL DEFAULT 'active' CHECK (deletion_state IN ('active', 'deleted', 'protected', 'suspended', 'tombstoned')),
  deleted_at TIMESTAMPTZ,
  tombstone_reason TEXT,
  followers_count BIGINT CHECK (followers_count IS NULL OR followers_count >= 0),
  following_count BIGINT CHECK (following_count IS NULL OR following_count >= 0),
  post_count BIGINT CHECK (post_count IS NULL OR post_count >= 0),
  listed_count BIGINT CHECK (listed_count IS NULL OR listed_count >= 0),
  account_created_at TIMESTAMPTZ,
  last_observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (platform_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_profiles_platform_username_lower
  ON public.profiles (platform_id, username_lower);
CREATE INDEX IF NOT EXISTS idx_profiles_active_followers
  ON public.profiles (followers_count DESC NULLS LAST)
  WHERE deletion_state = 'active' AND is_protected = FALSE;

-- 3. Posts (public indexed posts; no raw media binaries stored)
CREATE TABLE IF NOT EXISTS public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id UUID NOT NULL REFERENCES public.platforms(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  author_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_external_id TEXT NOT NULL,
  text TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(text, ''))) STORED,
  embedding VECTOR(1536),
  content_format TEXT NOT NULL DEFAULT 'text' CHECK (content_format IN ('text', 'image', 'video', 'link', 'thread', 'poll', 'quote', 'other')),
  post_type TEXT NOT NULL DEFAULT 'original' CHECK (post_type IN ('original', 'reply', 'quote', 'repost')),
  language TEXT NOT NULL DEFAULT 'en',
  published_at TIMESTAMPTZ NOT NULL,
  conversation_id TEXT,
  referenced_post_external_id TEXT,
  canonical_url TEXT NOT NULL,
  deletion_state TEXT NOT NULL DEFAULT 'active' CHECK (deletion_state IN ('active', 'deleted', 'protected', 'withheld', 'tombstoned')),
  deleted_at TIMESTAMPTZ,
  tombstone_reason TEXT,
  has_media BOOLEAN NOT NULL DEFAULT FALSE,
  media_types TEXT[] NOT NULL DEFAULT '{}',
  entities JSONB NOT NULL DEFAULT '{}'::jsonb,
  content_hash TEXT NOT NULL,
  -- Denormalized latest observed snapshot metrics (NULL = unavailable, never 0)
  latest_impressions BIGINT CHECK (latest_impressions IS NULL OR latest_impressions >= 0),
  latest_likes BIGINT CHECK (latest_likes IS NULL OR latest_likes >= 0),
  latest_replies BIGINT CHECK (latest_replies IS NULL OR latest_replies >= 0),
  latest_reposts BIGINT CHECK (latest_reposts IS NULL OR latest_reposts >= 0),
  latest_quotes BIGINT CHECK (latest_quotes IS NULL OR latest_quotes >= 0),
  latest_bookmarks BIGINT CHECK (latest_bookmarks IS NULL OR latest_bookmarks >= 0),
  latest_engagement BIGINT CHECK (latest_engagement IS NULL OR latest_engagement >= 0),
  latest_metrics_observed_at TIMESTAMPTZ,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (platform_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_posts_search_vector ON public.posts USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_posts_text_trgm ON public.posts USING GIN (text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_posts_published_at ON public.posts (published_at DESC, id DESC) WHERE deletion_state = 'active';
CREATE INDEX IF NOT EXISTS idx_posts_author_published ON public.posts (author_profile_id, published_at DESC) WHERE deletion_state = 'active';
CREATE INDEX IF NOT EXISTS idx_posts_format_type ON public.posts (content_format, post_type, published_at DESC) WHERE deletion_state = 'active';
CREATE INDEX IF NOT EXISTS idx_posts_latest_engagement ON public.posts (latest_engagement DESC NULLS LAST, published_at DESC) WHERE deletion_state = 'active';
CREATE INDEX IF NOT EXISTS idx_posts_latest_impressions ON public.posts (latest_impressions DESC NULLS LAST, published_at DESC) WHERE deletion_state = 'active';

-- 4. Post Metric Snapshots (append-only time series; missing counts MUST be NULL)
CREATE TABLE IF NOT EXISTS public.post_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  impressions BIGINT CHECK (impressions IS NULL OR impressions >= 0),
  likes BIGINT CHECK (likes IS NULL OR likes >= 0),
  replies BIGINT CHECK (replies IS NULL OR replies >= 0),
  reposts BIGINT CHECK (reposts IS NULL OR reposts >= 0),
  quotes BIGINT CHECK (quotes IS NULL OR quotes >= 0),
  bookmarks BIGINT CHECK (bookmarks IS NULL OR bookmarks >= 0),
  engagement_total BIGINT CHECK (engagement_total IS NULL OR engagement_total >= 0),
  engagement_definition_version TEXT NOT NULL DEFAULT 'x_v2_non_overlapping_v1',
  source_provider TEXT NOT NULL DEFAULT 'x_official',
  is_correction_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  raw_metric_keys TEXT[] NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_post_metrics_post_observed
  ON public.post_metrics (post_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_metrics_observed_at
  ON public.post_metrics (observed_at DESC);

-- 5. Profile Metric Snapshots (for verified creator growth over time)
CREATE TABLE IF NOT EXISTS public.profile_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  followers_count BIGINT CHECK (followers_count IS NULL OR followers_count >= 0),
  following_count BIGINT CHECK (following_count IS NULL OR following_count >= 0),
  post_count BIGINT CHECK (post_count IS NULL OR post_count >= 0),
  listed_count BIGINT CHECK (listed_count IS NULL OR listed_count >= 0),
  source_provider TEXT NOT NULL DEFAULT 'x_official'
);

CREATE INDEX IF NOT EXISTS idx_profile_metrics_profile_observed
  ON public.profile_metrics (profile_id, observed_at DESC);

-- 6. Author Baselines (comparable age & format medians)
CREATE TABLE IF NOT EXISTS public.baselines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content_format TEXT NOT NULL,
  age_bucket_hours INTEGER NOT NULL,
  metric_basis TEXT NOT NULL CHECK (metric_basis IN ('views', 'engagement')),
  median_value DOUBLE PRECISION NOT NULL,
  p75_value DOUBLE PRECISION,
  sample_size INTEGER NOT NULL CHECK (sample_size >= 0),
  window_days INTEGER NOT NULL DEFAULT 90,
  formula_version TEXT NOT NULL DEFAULT 'v1.0.0',
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (profile_id, content_format, age_bucket_hours, metric_basis, formula_version)
);

-- 7. Deterministic Scores (versioned, reproducible from snapshots)
CREATE TABLE IF NOT EXISTS public.scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  formula_version TEXT NOT NULL DEFAULT 'v1.0.0',
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  engagement_total BIGINT,
  engagement_rate DOUBLE PRECISION,
  follower_efficiency DOUBLE PRECISION,
  outlier_score DOUBLE PRECISION,
  outlier_metric_basis TEXT NOT NULL DEFAULT 'unavailable' CHECK (outlier_metric_basis IN ('views', 'engagement', 'unavailable')),
  outlier_comparison_mode TEXT NOT NULL DEFAULT 'insufficient_data' CHECK (outlier_comparison_mode IN ('age_matched', 'provisional_lifetime', 'insufficient_data')),
  outlier_sample_size INTEGER NOT NULL DEFAULT 0,
  outlier_confidence TEXT NOT NULL DEFAULT 'insufficient' CHECK (outlier_confidence IN ('high', 'medium', 'low', 'insufficient')),
  velocity_per_hour DOUBLE PRECISION,
  velocity_metric_basis TEXT CHECK (velocity_metric_basis IS NULL OR velocity_metric_basis IN ('views', 'engagement')),
  velocity_correction_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  acceleration_per_hour_sq DOUBLE PRECISION,
  acceleration_correction_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  snapshot_count INTEGER NOT NULL DEFAULT 0,
  missing_fields TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (post_id, formula_version)
);

CREATE INDEX IF NOT EXISTS idx_scores_outlier ON public.scores (outlier_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_scores_velocity ON public.scores (velocity_per_hour DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_scores_acceleration ON public.scores (acceleration_per_hour_sq DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_scores_post_id ON public.scores (post_id);

-- 8. Topics & Post-Topic Classification
CREATE TABLE IF NOT EXISTS public.topics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  seed_tier INTEGER NOT NULL DEFAULT 1,
  is_seeded BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  post_count_7d INTEGER NOT NULL DEFAULT 0,
  creator_count_7d INTEGER NOT NULL DEFAULT 0,
  trend_score DOUBLE PRECISION,
  trend_window_hours INTEGER NOT NULL DEFAULT 24,
  coverage_note TEXT NOT NULL DEFAULT 'Sampled English X index only; does not represent all of X.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.post_topics (
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  topic_id UUID NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  classifier_source TEXT NOT NULL CHECK (classifier_source IN ('keyword', 'openai', 'hybrid')),
  model_name TEXT,
  prompt_version TEXT,
  content_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_post_topics_topic_id ON public.post_topics (topic_id, confidence DESC);

-- 9. OpenAI Classification & Research Cache
CREATE TABLE IF NOT EXISTS public.ai_classification_cache (
  content_hash TEXT NOT NULL,
  model_name TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  task_type TEXT NOT NULL CHECK (task_type IN ('topic_classification', 'research_filter')),
  result JSONB NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (content_hash, model_name, prompt_version, task_type)
);

-- 10. Autonomous Discovery Queries
CREATE TABLE IF NOT EXISTS public.discovery_queries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id UUID NOT NULL REFERENCES public.platforms(id) ON DELETE CASCADE,
  topic_id UUID REFERENCES public.topics(id) ON DELETE SET NULL,
  query_text TEXT NOT NULL,
  query_variant_type TEXT NOT NULL DEFAULT 'topic_seed' CHECK (query_variant_type IN ('topic_seed', 'creator_mention', 'user_search_gap', 'exploration', 'refresh')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'retired')),
  last_cursor TEXT,
  newest_external_id TEXT,
  window_start TIMESTAMPTZ,
  window_end TIMESTAMPTZ,
  total_runs INTEGER NOT NULL DEFAULT 0,
  total_fetched INTEGER NOT NULL DEFAULT 0,
  total_unique_ingested INTEGER NOT NULL DEFAULT 0,
  total_duplicates INTEGER NOT NULL DEFAULT 0,
  yield_score DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  duplication_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  is_exploration_slot BOOLEAN NOT NULL DEFAULT FALSE,
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (platform_id, query_text)
);

CREATE INDEX IF NOT EXISTS idx_discovery_queries_schedule
  ON public.discovery_queries (status, next_run_at ASC, yield_score DESC);

-- 11. Durable Jobs Queue (with leasing, deduplication, jittered retry, dead-letter)
CREATE TABLE IF NOT EXISTS public.jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL CHECK (job_type IN (
    'discovery_search',
    'author_timeline',
    'batch_metrics_refresh',
    'topic_classify',
    'score_recompute',
    'creator_request_ingest',
    'compliance_sweep',
    'deletion_propagate',
    'connected_account_sync',
    'alert_dispatch'
  )),
  dedupe_key TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'leased', 'completed', 'failed', 'dead_letter', 'cancelled')),
  priority INTEGER NOT NULL DEFAULT 50,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  leased_by TEXT,
  lease_expires_at TIMESTAMPTZ,
  run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  result JSONB,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_dedupe_active
  ON public.jobs (dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'leased');
CREATE INDEX IF NOT EXISTS idx_jobs_poll
  ON public.jobs (status, run_after ASC, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_jobs_lease_expiry
  ON public.jobs (lease_expires_at)
  WHERE status = 'leased';

-- 12. Provider Usage & Cost Reconciliation Ledger
CREATE TABLE IF NOT EXISTS public.provider_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('x_official', 'openai', 'email')),
  endpoint TEXT NOT NULL,
  operation TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1,
  records_returned INTEGER NOT NULL DEFAULT 0,
  unique_records_ingested INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  latency_ms INTEGER,
  rate_limit_remaining INTEGER,
  rate_limit_reset_at TIMESTAMPTZ,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  actual_cost_usd NUMERIC(12, 6),
  reconciliation_note TEXT,
  job_id UUID REFERENCES public.jobs(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_provider_usage_created
  ON public.provider_usage (provider, created_at DESC);

-- 13. User Profiles (extends Supabase auth.users; free launch, configurable quotas, NO billing)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  daily_search_quota INTEGER NOT NULL DEFAULT 150,
  daily_ai_quota INTEGER NOT NULL DEFAULT 25,
  daily_api_quota INTEGER NOT NULL DEFAULT 500,
  daily_creator_request_quota INTEGER NOT NULL DEFAULT 10,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  research_allowance_bonus INTEGER NOT NULL DEFAULT 0,
  email_alerts_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 14. Connected Accounts (Official X OAuth 2.0 PKCE; encrypted tokens)
CREATE TABLE IF NOT EXISTS public.connected_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  platform_id UUID NOT NULL REFERENCES public.platforms(id) ON DELETE RESTRICT,
  external_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT,
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'revoked', 'expired', 'disconnected')),
  last_synced_at TIMESTAMPTZ,
  sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform_id, external_user_id)
);

-- 15. Private Account Metrics (STRICTLY isolated from public index via RLS)
CREATE TABLE IF NOT EXISTS public.private_account_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  connected_account_id UUID NOT NULL REFERENCES public.connected_accounts(id) ON DELETE CASCADE,
  external_post_id TEXT NOT NULL,
  post_text_excerpt TEXT,
  published_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  impressions BIGINT,
  likes BIGINT,
  replies BIGINT,
  reposts BIGINT,
  quotes BIGINT,
  bookmarks BIGINT,
  url_link_clicks BIGINT,
  user_profile_clicks BIGINT,
  metric_scope TEXT NOT NULL DEFAULT 'public' CHECK (metric_scope IN ('public', 'non_public', 'organic')),
  authorized_fields TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_private_account_metrics_user
  ON public.private_account_metrics (user_id, connected_account_id, observed_at DESC);

-- 16. Saved Searches, Bookmarks, Watchlists & Opt-in Alerts
CREATE TABLE IF NOT EXISTS public.saved_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  query_text TEXT NOT NULL DEFAULT '',
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_by TEXT NOT NULL DEFAULT 'outlier_desc',
  alert_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  alert_frequency TEXT NOT NULL DEFAULT 'off' CHECK (alert_frequency IN ('off', 'daily', 'weekly')),
  last_alerted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  collection_name TEXT NOT NULL DEFAULT 'General',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS public.watchlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.watchlist_items (
  watchlist_id UUID NOT NULL REFERENCES public.watchlists(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (watchlist_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  saved_search_id UUID REFERENCES public.saved_searches(id) ON DELETE SET NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('saved_search_digest', 'ops_anomaly', 'ops_failure')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'suppressed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. Creator Requests (deduplicated community queue)
CREATE TABLE IF NOT EXISTS public.creator_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id UUID NOT NULL REFERENCES public.platforms(id) ON DELETE RESTRICT,
  requested_username TEXT NOT NULL,
  requested_username_lower TEXT GENERATED ALWAYS AS (lower(requested_username)) STORED,
  requested_by_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'not_found', 'protected', 'rejected')),
  request_count INTEGER NOT NULL DEFAULT 1,
  resolved_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  job_id UUID REFERENCES public.jobs(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (platform_id, requested_username_lower)
);

-- 18. Referrals (configurable research allowances; no billing)
CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'attributed' CHECK (status IN ('attributed', 'rewarded')),
  allowance_granted INTEGER NOT NULL DEFAULT 25,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 19. Scoped Hashed API Tokens (REST API & Read-Only MCP)
CREATE TABLE IF NOT EXISTS public.api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['search:read', 'creators:read', 'trends:read', 'posts:read', 'mcp:read'],
  rate_limit_per_hour INTEGER NOT NULL DEFAULT 120,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 20. Rate Limit & Configurable Quota Tracking
CREATE TABLE IF NOT EXISTS public.usage_quotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_key TEXT NOT NULL,
  quota_type TEXT NOT NULL CHECK (quota_type IN (
    'public_search',
    'user_search',
    'ai_research',
    'api_request',
    'mcp_request',
    'creator_request',
    'grader'
  )),
  window_date DATE NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  used_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (subject_key, quota_type, window_date)
);

-- 21. Audit Events
CREATE TABLE IF NOT EXISTS public.audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'admin', 'system', 'cron', 'api_token')),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_created ON public.audit_events (created_at DESC);

-- 22. Feature Flags
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 23. Deletion Requests & Compliance Tombstones
CREATE TABLE IF NOT EXISTS public.deletion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('post_tombstone', 'profile_tombstone', 'user_account_deletion', 'provider_compliance')),
  platform_id UUID REFERENCES public.platforms(id) ON DELETE SET NULL,
  target_external_id TEXT,
  target_user_id UUID,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 24. System Settings (owner controls, emergency stop, concurrency, refresh policy, retention)
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 25. OAuth PKCE State Store (short-lived server-only CSRF + verifier store)
CREATE TABLE IF NOT EXISTS public.oauth_states (
  state TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  platform_slug TEXT NOT NULL DEFAULT 'x',
  code_verifier_encrypted TEXT NOT NULL,
  redirect_after TEXT NOT NULL DEFAULT '/account',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
