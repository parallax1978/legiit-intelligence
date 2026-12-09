-- Migration 0002: Row-Level Security (RLS), tenant isolation, role protection,
-- atomic queue leasing, quota enforcement, and deletion propagation RPCs.

-- Helper: check if current authenticated user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- Prevent non-service-role users from escalating their own role or quotas
CREATE OR REPLACE FUNCTION public.prevent_user_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Forbidden: role cannot be modified by user';
    END IF;
    IF NEW.daily_search_quota IS DISTINCT FROM OLD.daily_search_quota
      OR NEW.daily_ai_quota IS DISTINCT FROM OLD.daily_ai_quota
      OR NEW.daily_api_quota IS DISTINCT FROM OLD.daily_api_quota
      OR NEW.daily_creator_request_quota IS DISTINCT FROM OLD.daily_creator_request_quota
      OR NEW.research_allowance_bonus IS DISTINCT FROM OLD.research_allowance_bonus THEN
      RAISE EXCEPTION 'Forbidden: quotas can only be updated by an administrator';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_user_privilege_escalation ON public.user_profiles;
CREATE TRIGGER trg_prevent_user_privilege_escalation
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_user_privilege_escalation();

-- Auto-create user_profiles row on Supabase Auth signup (always role = 'user')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
  v_ref_code TEXT;
  v_referrer_id UUID;
BEGIN
  v_code := 'LI' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_ref_code := nullif(trim(coalesce(NEW.raw_user_meta_data ->> 'referral_code', '')), '');

  IF v_ref_code IS NOT NULL THEN
    SELECT id INTO v_referrer_id
    FROM public.user_profiles
    WHERE referral_code = upper(v_ref_code)
    LIMIT 1;
  END IF;

  INSERT INTO public.user_profiles (id, email, display_name, role, referral_code, referred_by_user_id)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data ->> 'display_name', '')), ''),
    'user',
    v_code,
    v_referrer_id
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_referrer_id IS NOT NULL AND v_referrer_id <> NEW.id THEN
    INSERT INTO public.referrals (referrer_user_id, referred_user_id, referral_code, status, allowance_granted)
    VALUES (v_referrer_id, NEW.id, upper(v_ref_code), 'rewarded', 25)
    ON CONFLICT (referred_user_id) DO NOTHING;

    UPDATE public.user_profiles
    SET research_allowance_bonus = research_allowance_bonus + 25
    WHERE id IN (v_referrer_id, NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Enable RLS on ALL tables
ALTER TABLE public.platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_classification_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_queries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connected_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_account_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;

-- Public read policies (active, non-tombstoned public index ONLY)
CREATE POLICY "platforms_public_read" ON public.platforms
  FOR SELECT USING (TRUE);

CREATE POLICY "profiles_public_read_active" ON public.profiles
  FOR SELECT USING (deletion_state = 'active' AND is_protected = FALSE);

CREATE POLICY "posts_public_read_active" ON public.posts
  FOR SELECT USING (deletion_state = 'active');

CREATE POLICY "post_metrics_public_read_active" ON public.post_metrics
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_metrics.post_id AND p.deletion_state = 'active')
  );

CREATE POLICY "profile_metrics_public_read_active" ON public.profile_metrics
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = profile_metrics.profile_id AND pr.deletion_state = 'active' AND pr.is_protected = FALSE)
  );

CREATE POLICY "baselines_public_read" ON public.baselines
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = baselines.profile_id AND pr.deletion_state = 'active' AND pr.is_protected = FALSE)
  );

CREATE POLICY "scores_public_read_active" ON public.scores
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.posts p WHERE p.id = scores.post_id AND p.deletion_state = 'active')
  );

CREATE POLICY "topics_public_read" ON public.topics
  FOR SELECT USING (active = TRUE);

CREATE POLICY "post_topics_public_read" ON public.post_topics
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_topics.post_id AND p.deletion_state = 'active')
  );

CREATE POLICY "feature_flags_public_read" ON public.feature_flags
  FOR SELECT USING (TRUE);

-- Strict tenant isolation policies (users see/modify ONLY their own rows)
CREATE POLICY "user_profiles_select_own" ON public.user_profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());
CREATE POLICY "user_profiles_update_own" ON public.user_profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "connected_accounts_select_own" ON public.connected_accounts
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "connected_accounts_delete_own" ON public.connected_accounts
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "private_account_metrics_select_own" ON public.private_account_metrics
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "private_account_metrics_delete_own" ON public.private_account_metrics
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "saved_searches_crud_own" ON public.saved_searches
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "bookmarks_crud_own" ON public.bookmarks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "watchlists_crud_own" ON public.watchlists
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "watchlist_items_crud_own" ON public.watchlist_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.watchlists w WHERE w.id = watchlist_items.watchlist_id AND w.user_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.watchlists w WHERE w.id = watchlist_items.watchlist_id AND w.user_id = auth.uid())
  );

CREATE POLICY "alerts_select_own" ON public.alerts
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "creator_requests_select_own_or_admin" ON public.creator_requests
  FOR SELECT USING (auth.uid() = requested_by_user_id OR public.is_admin());
CREATE POLICY "creator_requests_insert_auth" ON public.creator_requests
  FOR INSERT WITH CHECK (auth.uid() = requested_by_user_id);

CREATE POLICY "referrals_select_own" ON public.referrals
  FOR SELECT USING (auth.uid() = referrer_user_id OR auth.uid() = referred_user_id OR public.is_admin());

CREATE POLICY "api_tokens_crud_own" ON public.api_tokens
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "deletion_requests_select_own_or_admin" ON public.deletion_requests
  FOR SELECT USING (auth.uid() = requested_by OR public.is_admin());

-- Admin-only operational tables (service_role bypasses RLS automatically; non-admins denied)
CREATE POLICY "jobs_admin_read" ON public.jobs
  FOR SELECT USING (public.is_admin());
CREATE POLICY "provider_usage_admin_read" ON public.provider_usage
  FOR SELECT USING (public.is_admin());
CREATE POLICY "discovery_queries_admin_read" ON public.discovery_queries
  FOR SELECT USING (public.is_admin());
CREATE POLICY "audit_events_admin_read" ON public.audit_events
  FOR SELECT USING (public.is_admin());
CREATE POLICY "system_settings_admin_read" ON public.system_settings
  FOR SELECT USING (public.is_admin());
-- ai_classification_cache, usage_quotas, oauth_states: server/service_role ONLY (no client policies)

-- Atomic durable job leasing (FOR UPDATE SKIP LOCKED)
CREATE OR REPLACE FUNCTION public.lease_next_jobs(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 5,
  p_lease_seconds INTEGER DEFAULT 240
)
RETURNS SETOF public.jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Requeue expired leases first
  UPDATE public.jobs
  SET status = CASE WHEN attempts >= max_attempts THEN 'dead_letter' ELSE 'pending' END,
      leased_by = NULL,
      lease_expires_at = NULL,
      last_error = coalesce(last_error, 'Lease expired before completion'),
      updated_at = now()
  WHERE status = 'leased' AND lease_expires_at < now();

  RETURN QUERY
  WITH candidate AS (
    SELECT id
    FROM public.jobs
    WHERE status = 'pending'
      AND run_after <= now()
    ORDER BY priority DESC, run_after ASC, created_at ASC
    LIMIT greatest(1, least(p_limit, 25))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.jobs j
  SET status = 'leased',
      leased_by = p_worker_id,
      lease_expires_at = now() + make_interval(secs => greatest(30, least(p_lease_seconds, 900))),
      started_at = coalesce(j.started_at, now()),
      attempts = j.attempts + 1,
      updated_at = now()
  FROM candidate
  WHERE j.id = candidate.id
  RETURNING j.*;
END;
$$;

-- Atomic quota / rate-limit consumption
CREATE OR REPLACE FUNCTION public.consume_quota(
  p_subject_key TEXT,
  p_quota_type TEXT,
  p_limit INTEGER
)
RETURNS TABLE(allowed BOOLEAN, used INTEGER, remaining INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'UTC')::date;
  v_used INTEGER;
BEGIN
  INSERT INTO public.usage_quotas (subject_key, quota_type, window_date, used_count, updated_at)
  VALUES (p_subject_key, p_quota_type, v_today, 0, now())
  ON CONFLICT (subject_key, quota_type, window_date) DO NOTHING;

  SELECT used_count INTO v_used
  FROM public.usage_quotas
  WHERE subject_key = p_subject_key
    AND quota_type = p_quota_type
    AND window_date = v_today
  FOR UPDATE;

  IF v_used >= p_limit THEN
    RETURN QUERY SELECT FALSE, v_used, 0;
    RETURN;
  END IF;

  UPDATE public.usage_quotas
  SET used_count = used_count + 1,
      updated_at = now()
  WHERE subject_key = p_subject_key
    AND quota_type = p_quota_type
    AND window_date = v_today
  RETURNING used_count INTO v_used;

  RETURN QUERY SELECT TRUE, v_used, greatest(0, p_limit - v_used);
END;
$$;

-- Compliance deletion & tombstone propagation for a post
CREATE OR REPLACE FUNCTION public.propagate_post_tombstone(
  p_platform_slug TEXT,
  p_external_id TEXT,
  p_reason TEXT,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post_id UUID;
BEGIN
  SELECT po.id INTO v_post_id
  FROM public.posts po
  JOIN public.platforms pl ON pl.id = po.platform_id
  WHERE pl.slug = p_platform_slug AND po.external_id = p_external_id;

  IF v_post_id IS NULL THEN
    RETURN FALSE;
  END IF;

  UPDATE public.posts
  SET text = '[Removed in compliance with source platform deletion or protection request]',
      embedding = NULL,
      entities = '{}'::jsonb,
      deletion_state = 'tombstoned',
      deleted_at = now(),
      tombstone_reason = p_reason,
      updated_at = now()
  WHERE id = v_post_id;

  DELETE FROM public.post_topics WHERE post_id = v_post_id;
  DELETE FROM public.bookmarks WHERE post_id = v_post_id;
  DELETE FROM public.scores WHERE post_id = v_post_id;

  INSERT INTO public.audit_events (actor_user_id, actor_type, action, target_type, target_id, metadata)
  VALUES (
    p_actor_user_id,
    CASE WHEN p_actor_user_id IS NULL THEN 'system' ELSE 'admin' END,
    'post_tombstoned',
    'post',
    p_external_id,
    jsonb_build_object('platform', p_platform_slug, 'reason', p_reason, 'post_uuid', v_post_id)
  );

  RETURN TRUE;
END;
$$;

-- Compliance deletion & tombstone propagation for a profile (cascades to posts)
CREATE OR REPLACE FUNCTION public.propagate_profile_tombstone(
  p_platform_slug TEXT,
  p_external_id TEXT,
  p_reason TEXT,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile_id UUID;
  v_count INTEGER := 0;
  v_post RECORD;
BEGIN
  SELECT pr.id INTO v_profile_id
  FROM public.profiles pr
  JOIN public.platforms pl ON pl.id = pr.platform_id
  WHERE pl.slug = p_platform_slug AND pr.external_id = p_external_id;

  IF v_profile_id IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_post IN
    SELECT external_id FROM public.posts WHERE author_profile_id = v_profile_id AND deletion_state = 'active'
  LOOP
    PERFORM public.propagate_post_tombstone(p_platform_slug, v_post.external_id, p_reason, p_actor_user_id);
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.profiles
  SET display_name = NULL,
      bio = NULL,
      profile_image_url = NULL,
      is_protected = TRUE,
      deletion_state = 'tombstoned',
      deleted_at = now(),
      tombstone_reason = p_reason,
      updated_at = now()
  WHERE id = v_profile_id;

  DELETE FROM public.watchlist_items WHERE profile_id = v_profile_id;
  DELETE FROM public.baselines WHERE profile_id = v_profile_id;

  INSERT INTO public.audit_events (actor_user_id, actor_type, action, target_type, target_id, metadata)
  VALUES (
    p_actor_user_id,
    CASE WHEN p_actor_user_id IS NULL THEN 'system' ELSE 'admin' END,
    'profile_tombstoned',
    'profile',
    p_external_id,
    jsonb_build_object('platform', p_platform_slug, 'reason', p_reason, 'posts_tombstoned', v_count)
  );

  RETURN v_count;
END;
$$;
