-- Migration 0006: Align schema permanently with xAI Grok (api.x.ai + x_search) architecture.

ALTER TABLE public.post_topics
  DROP CONSTRAINT IF EXISTS post_topics_classifier_source_check;

ALTER TABLE public.post_topics
  ADD CONSTRAINT post_topics_classifier_source_check
  CHECK (classifier_source IN ('keyword', 'grok', 'openai', 'hybrid'));

ALTER TABLE public.connected_accounts
  ALTER COLUMN access_token_encrypted DROP NOT NULL;

UPDATE public.platforms
SET adapter_key = 'xai_grok',
    config = jsonb_set(
      coalesce(config, '{}'::jsonb),
      '{provider}',
      '"xai_grok"'::jsonb,
      true
    ),
    updated_at = now()
WHERE slug = 'x';

UPDATE public.feature_flags
SET description = 'Enable live public X discovery and intelligence via xAI Grok x_search.'
WHERE key = 'platform_x_enabled';

UPDATE public.feature_flags
SET description = 'Enable own-handle creator tracking and public metric benchmarking in Account workspace via xAI Grok.'
WHERE key = 'connected_x_analytics_enabled';
