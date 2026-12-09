# Legiit Intelligence — Operations Runbook

## 1. Architecture Overview
- **Web & API**: Next.js 15 App Router on Vercel (`https://legiit-intelligence.vercel.app`)
- **Self-Expanding Database & Auth**: Supabase Postgres 17 + RLS on all 34 tables (`tlqrfqqusbgoyclvpczg`, migrations `0001`–`0007`)
- **Autonomous Intelligence Engine (`XAI_API_KEY`)**:
  - Live public X research via `POST https://api.x.ai/v1/responses` (`x_search`: `x_keyword_search`, `x_semantic_search`, `x_user_search`, `x_thread_fetch`) with `tool_choice: "required"` and strict JSON Schema outputs
  - Multi-step intent planning, semantic relevance gating, adaptive query refinement, report synthesis, content opportunity generation, and original content creation via `POST https://api.x.ai/v1/chat/completions` (`grok-4.20-0309-non-reasoning`)

## 2. Scheduled Autonomous Cron Endpoints (`vercel.json`)
All cron routes validate `Authorization: Bearer <CRON_SECRET>` using constant-time comparison:
- `GET /api/cron/agents`: Runs autonomous background intelligence agents (`agent_emerging_topics`, `agent_opportunity_scout`, `agent_follow_up_lead`) to discover rising narratives, hooks, and content opportunities and refresh live homepage briefings (`intelligence_briefings`) without user initiation.
- `GET /api/cron/discover`: Schedules yield-weighted English topic discovery queries and fresh post metric refreshes.
- `GET /api/cron/worker`: Leases bounded durable Postgres jobs (`FOR UPDATE SKIP LOCKED`) with jittered retries and dead-letter handling.
- `GET /api/cron/compliance`: Verifies active posts via `x_thread_fetch` and propagates tombstones for deleted/protected content.
- `GET /api/cron/alerts`: Dispatches opt-in saved search digests (when `EMAIL_API_KEY` is configured).

## 3. Admin Operations (`/admin`)
Protected by server-side admin role authorization (`ADMIN_EMAILS=info@superstarseo.com`):
- **Emergency Stop** & **Collection Master Switch**
- **Live Controls**: `Grok Smoke Test`, `Run Intelligence Agents`, `Queue Discovery`, `Run Worker Batch`
- **Spend Telemetry**: Exact xAI `x_search` spend vs. Grok AI spend from `usage.cost_in_usd_ticks`
- **Compliance Tombstones**: Immediate post/profile tombstone propagation with audit log

## 4. Incident Playbooks
- **xAI Credits Exhausted (`402` or credit-depleted `403`)**: Workers halt cleanly (`CREDITS_EXHAUSTED`), log `xai_credits_exhausted_halt`, and prompt owner to replenish credits at `https://console.x.ai`.
- **Rate Limit (`429`)**: Automatic `Retry-After` + jittered exponential backoff.
