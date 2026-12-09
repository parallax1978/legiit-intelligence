-- Migration 0007: Autonomous AI Social Intelligence Engine tables, RLS, and background agent job types.

-- 1. Conversational Research Sessions (persistent & shareable)
CREATE TABLE IF NOT EXISTS public.research_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  share_slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  initial_objective TEXT NOT NULL,
  business_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  turn_count INTEGER NOT NULL DEFAULT 0,
  total_verified_sources INTEGER NOT NULL DEFAULT 0,
  latest_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_research_sessions_user ON public.research_sessions (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_sessions_share ON public.research_sessions (share_slug);

-- 2. Multi-Turn Research Records (full agentic trail + adaptive structured report + verified sources)
CREATE TABLE IF NOT EXISTS public.research_turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.research_sessions(id) ON DELETE CASCADE,
  turn_index INTEGER NOT NULL,
  user_prompt TEXT NOT NULL,
  intent_plan JSONB NOT NULL DEFAULT '{}'::jsonb,
  search_rounds JSONB NOT NULL DEFAULT '[]'::jsonb,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  verified_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  content_opportunities JSONB NOT NULL DEFAULT '[]'::jsonb,
  generated_content JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_creators JSONB NOT NULL DEFAULT '[]'::jsonb,
  reused_db_count INTEGER NOT NULL DEFAULT 0,
  live_fetched_count INTEGER NOT NULL DEFAULT 0,
  rejected_irrelevant_count INTEGER NOT NULL DEFAULT 0,
  refined_search_performed BOOLEAN NOT NULL DEFAULT FALSE,
  model_used TEXT,
  xai_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, turn_index)
);

CREATE INDEX IF NOT EXISTS idx_research_turns_session ON public.research_turns (session_id, turn_index ASC);

-- 3. Autonomous Background Intelligence Briefings (immediately useful homepage & personalized feed)
CREATE TABLE IF NOT EXISTS public.intelligence_briefings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  briefing_type TEXT NOT NULL CHECK (briefing_type IN (
    'trending_now',
    'emerging_topics',
    'content_opportunities',
    'recurring_hooks',
    'controversial_discussions',
    'personalized'
  )),
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  topic_slug TEXT,
  title TEXT NOT NULL,
  executive_summary TEXT NOT NULL,
  structured_findings JSONB NOT NULL DEFAULT '{}'::jsonb,
  supporting_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence_note TEXT NOT NULL DEFAULT 'Grounded in verified public X posts via xAI Grok x_search; AI interpretations labeled separately.',
  model_used TEXT,
  xai_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_briefings_type_active
  ON public.intelligence_briefings (briefing_type, is_active, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_briefings_user
  ON public.intelligence_briefings (user_id, generated_at DESC);

-- 4. Natural-Language User Business Personalization (zero complex monitoring setup)
CREATE TABLE IF NOT EXISTS public.user_business_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  business_description TEXT NOT NULL DEFAULT '',
  target_audience TEXT NOT NULL DEFAULT '',
  niche_interests TEXT NOT NULL DEFAULT '',
  content_objectives TEXT NOT NULL DEFAULT '',
  parsed_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Expand durable jobs queue to support autonomous intelligence agents
ALTER TABLE public.jobs
  DROP CONSTRAINT IF EXISTS jobs_job_type_check;

ALTER TABLE public.jobs
  ADD CONSTRAINT jobs_job_type_check
  CHECK (job_type IN (
    'discovery_search',
    'author_timeline',
    'batch_metrics_refresh',
    'profile_refresh',
    'topic_classify',
    'compliance_sweep',
    'creator_request_ingest',
    'alert_dispatch',
    'recompute_scores',
    'agent_emerging_topics',
    'agent_opportunity_scout',
    'agent_follow_up_lead',
    'agent_refresh_briefings'
  ));

-- 6. Enable Row-Level Security (RLS) on all 4 new tables
ALTER TABLE public.research_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_briefings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_business_profiles ENABLE ROW LEVEL SECURITY;

-- Public shareable research sessions & owner-private sessions
DROP POLICY IF EXISTS "research_sessions_select" ON public.research_sessions;
CREATE POLICY "research_sessions_select" ON public.research_sessions
  FOR SELECT USING (is_public = TRUE OR auth.uid() = user_id);

DROP POLICY IF EXISTS "research_sessions_owner_modify" ON public.research_sessions;
CREATE POLICY "research_sessions_owner_modify" ON public.research_sessions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "research_turns_select" ON public.research_turns;
CREATE POLICY "research_turns_select" ON public.research_turns
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.research_sessions s
      WHERE s.id = research_turns.session_id
        AND (s.is_public = TRUE OR s.user_id = auth.uid())
    )
  );

-- Public active intelligence briefings (user_id IS NULL) + owner personalized briefings
DROP POLICY IF EXISTS "intelligence_briefings_select" ON public.intelligence_briefings;
CREATE POLICY "intelligence_briefings_select" ON public.intelligence_briefings
  FOR SELECT USING (
    (user_id IS NULL AND is_active = TRUE)
    OR auth.uid() = user_id
  );

-- Strict tenant isolation on natural-language business profile
DROP POLICY IF EXISTS "user_business_profiles_owner" ON public.user_business_profiles;
CREATE POLICY "user_business_profiles_owner" ON public.user_business_profiles
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
