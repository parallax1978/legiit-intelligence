-- Migration 0008: Cost Intelligence telemetry, semantic research caching, query deduplication, and unit-economics analytics.

-- 1. Enrich provider_usage with exact provider-reported tokens, x_search tool counts, actual vs estimated cost, and attribution
ALTER TABLE public.provider_usage
  ADD COLUMN IF NOT EXISTS model_name TEXT,
  ADD COLUMN IF NOT EXISTS cached_tokens INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS x_search_calls INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS x_posts_fetched INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS x_users_fetched INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS actual_cost_usd NUMERIC(10, 6),
  ADD COLUMN IF NOT EXISTS cost_source TEXT NOT NULL DEFAULT 'estimated',
  ADD COLUMN IF NOT EXISTS cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS duplicate_records_skipped INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.research_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS agent_type TEXT;

ALTER TABLE public.provider_usage
  DROP CONSTRAINT IF EXISTS provider_usage_cost_source_check;

ALTER TABLE public.provider_usage
  ADD CONSTRAINT provider_usage_cost_source_check
  CHECK (cost_source IN ('provider_reported', 'estimated', 'cached'));

-- Backfill existing xAI Responses rows (which recorded cost_in_usd_ticks / 1e10 into estimated_cost_usd)
UPDATE public.provider_usage
SET model_name = coalesce(model_name, 'grok-4.20-0309-non-reasoning'),
    actual_cost_usd = CASE
      WHEN actual_cost_usd IS NULL AND provider = 'xai_grok' AND estimated_cost_usd > 0
      THEN estimated_cost_usd
      ELSE actual_cost_usd
    END,
    cost_source = CASE
      WHEN provider = 'xai_grok' AND estimated_cost_usd > 0 THEN 'provider_reported'
      ELSE cost_source
    END,
    agent_type = coalesce(
      agent_type,
      CASE
        WHEN job_id IS NOT NULL THEN 'background_worker'
        WHEN operation LIKE 'intelligence_%' THEN 'user_research_ai'
        WHEN operation IN ('xai_lookup_profile', 'xai_user_timeline') THEN 'creator_lookup'
        ELSE 'x_search_research'
      END
    )
WHERE model_name IS NULL;

CREATE INDEX IF NOT EXISTS idx_provider_usage_created_cost
  ON public.provider_usage (created_at DESC, provider, operation);
CREATE INDEX IF NOT EXISTS idx_provider_usage_agent
  ON public.provider_usage (agent_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_usage_session
  ON public.provider_usage (session_id) WHERE session_id IS NOT NULL;

-- 2. Shared Semantic Research Cache (eliminates duplicate multi-step research across users)
CREATE TABLE IF NOT EXISTS public.research_semantic_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key TEXT NOT NULL UNIQUE,
  normalized_prompt TEXT NOT NULL,
  core_subject TEXT NOT NULL,
  business_context_hash TEXT NOT NULL DEFAULT 'none',
  session_id UUID NOT NULL REFERENCES public.research_sessions(id) ON DELETE CASCADE,
  turn_id UUID NOT NULL REFERENCES public.research_turns(id) ON DELETE CASCADE,
  verified_sources_count INTEGER NOT NULL DEFAULT 0,
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_hit_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_research_semantic_cache_lookup
  ON public.research_semantic_cache (cache_key, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_semantic_cache_subject
  ON public.research_semantic_cache (core_subject, expires_at DESC);

-- 3. x_search Query Deduplication Ledger (prevents re-running identical live X searches within freshness window)
CREATE TABLE IF NOT EXISTS public.query_dedupe_ledger (
  query_hash TEXT PRIMARY KEY,
  normalized_query TEXT NOT NULL,
  last_executed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  executions_count INTEGER NOT NULL DEFAULT 1,
  last_posts_fetched INTEGER NOT NULL DEFAULT 0,
  last_unique_ingested INTEGER NOT NULL DEFAULT 0,
  last_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  cooldown_until TIMESTAMPTZ NOT NULL DEFAULT now() + interval '6 hours'
);

CREATE INDEX IF NOT EXISTS idx_query_dedupe_cooldown
  ON public.query_dedupe_ledger (cooldown_until DESC);

-- Enable RLS on new operational tables (service role only)
ALTER TABLE public.research_semantic_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.query_dedupe_ledger ENABLE ROW LEVEL SECURITY;

-- Cancel backlog of low-value auto-spawned pending author_timeline jobs so credits are spent on high-value intelligence
UPDATE public.jobs
SET status = 'cancelled',
    last_error = 'Cancelled during cost optimization: creator timelines now fetched on-demand or for high-signal leads only.',
    updated_at = now()
WHERE status = 'pending'
  AND job_type = 'author_timeline';

-- Tune default collection_policy for disciplined background cadence
UPDATE public.system_settings
SET value = jsonb_set(
      jsonb_set(
        coalesce(value, '{}'::jsonb),
        '{max_jobs_per_cron}',
        '2'::jsonb,
        true
      ),
      '{max_results_per_search}',
      '8'::jsonb,
      true
    ),
    updated_at = now()
WHERE key = 'collection_policy';
