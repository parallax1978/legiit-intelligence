-- Migration 0005: Support first-party xAI Grok Responses API (x_search) provider adapter
-- alongside replaceable Official X API v2 adapter.

ALTER TABLE public.provider_usage
  DROP CONSTRAINT IF EXISTS provider_usage_provider_check;

ALTER TABLE public.provider_usage
  ADD CONSTRAINT provider_usage_provider_check
  CHECK (provider IN ('x_official', 'xai_grok', 'openai', 'email'));

UPDATE public.platforms
SET adapter_key = 'xai_grok',
    config = '{"api_version": "responses-v1", "base_url": "https://api.x.ai/v1", "tool": "x_search", "fallback_adapter": "x_official"}'::jsonb,
    updated_at = now()
WHERE slug = 'x';
