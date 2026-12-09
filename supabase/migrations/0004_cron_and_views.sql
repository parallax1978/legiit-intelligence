-- Migration 0004: Index coverage stats, equal-window topic trends RPC, and pg_cron guidance.

CREATE OR REPLACE FUNCTION public.get_index_coverage_summary()
RETURNS TABLE(
  active_posts BIGINT,
  active_creators BIGINT,
  posts_last_24h BIGINT,
  posts_last_7d BIGINT,
  last_post_ingested_at TIMESTAMPTZ,
  last_metric_observed_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (SELECT count(*) FROM public.posts WHERE deletion_state = 'active') AS active_posts,
    (SELECT count(*) FROM public.profiles WHERE deletion_state = 'active' AND is_protected = FALSE) AS active_creators,
    (SELECT count(*) FROM public.posts WHERE deletion_state = 'active' AND published_at >= now() - interval '24 hours') AS posts_last_24h,
    (SELECT count(*) FROM public.posts WHERE deletion_state = 'active' AND published_at >= now() - interval '7 days') AS posts_last_7d,
    (SELECT max(created_at) FROM public.posts WHERE deletion_state = 'active') AS last_post_ingested_at,
    (SELECT max(observed_at) FROM public.post_metrics) AS last_metric_observed_at;
$$;

-- Equal-window topic trend comparison (current window vs immediately preceding equal window)
CREATE OR REPLACE FUNCTION public.get_topic_trends(p_window_hours INTEGER DEFAULT 24, p_limit INTEGER DEFAULT 25)
RETURNS TABLE(
  topic_id UUID,
  slug TEXT,
  name TEXT,
  category TEXT,
  current_posts BIGINT,
  previous_posts BIGINT,
  current_creators BIGINT,
  previous_creators BIGINT,
  current_engagement BIGINT,
  previous_engagement BIGINT,
  post_growth_ratio DOUBLE PRECISION,
  creator_growth_ratio DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH bounds AS (
    SELECT
      now() AS now_ts,
      now() - make_interval(hours => greatest(1, least(p_window_hours, 720))) AS mid_ts,
      now() - make_interval(hours => greatest(1, least(p_window_hours, 720)) * 2) AS start_ts
  ),
  windowed AS (
    SELECT
      pt.topic_id,
      CASE WHEN p.published_at >= b.mid_ts THEN 'current' ELSE 'previous' END AS bucket,
      p.id AS post_id,
      p.author_profile_id,
      coalesce(p.latest_engagement, 0) AS engagement
    FROM public.post_topics pt
    JOIN public.posts p ON p.id = pt.post_id
    CROSS JOIN bounds b
    WHERE p.deletion_state = 'active'
      AND p.published_at >= b.start_ts
      AND p.published_at <= b.now_ts
  ),
  agg AS (
    SELECT
      topic_id,
      count(DISTINCT post_id) FILTER (WHERE bucket = 'current') AS current_posts,
      count(DISTINCT post_id) FILTER (WHERE bucket = 'previous') AS previous_posts,
      count(DISTINCT author_profile_id) FILTER (WHERE bucket = 'current') AS current_creators,
      count(DISTINCT author_profile_id) FILTER (WHERE bucket = 'previous') AS previous_creators,
      coalesce(sum(engagement) FILTER (WHERE bucket = 'current'), 0)::bigint AS current_engagement,
      coalesce(sum(engagement) FILTER (WHERE bucket = 'previous'), 0)::bigint AS previous_engagement
    FROM windowed
    GROUP BY topic_id
  )
  SELECT
    t.id AS topic_id,
    t.slug,
    t.name,
    t.category,
    coalesce(a.current_posts, 0) AS current_posts,
    coalesce(a.previous_posts, 0) AS previous_posts,
    coalesce(a.current_creators, 0) AS current_creators,
    coalesce(a.previous_creators, 0) AS previous_creators,
    coalesce(a.current_engagement, 0) AS current_engagement,
    coalesce(a.previous_engagement, 0) AS previous_engagement,
    CASE WHEN coalesce(a.previous_posts, 0) > 0 THEN (a.current_posts::double precision / a.previous_posts::double precision) ELSE NULL END AS post_growth_ratio,
    CASE WHEN coalesce(a.previous_creators, 0) > 0 THEN (a.current_creators::double precision / a.previous_creators::double precision) ELSE NULL END AS creator_growth_ratio
  FROM public.topics t
  LEFT JOIN agg a ON a.topic_id = t.id
  WHERE t.active = TRUE
  ORDER BY coalesce(a.current_posts, 0) DESC, coalesce(a.current_engagement, 0) DESC, t.name ASC
  LIMIT greatest(1, least(p_limit, 100));
$$;
