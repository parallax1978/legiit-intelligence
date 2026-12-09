# Legiit Intelligence — Operations Runbook

## 1. Architecture Overview
- **Web & API**: Next.js 15 App Router on Vercel (`https://legiit-intelligence.vercel.app`)
- **Self-Expanding Database & Auth**: Supabase Postgres 17 + RLS on all 36 tables (`tlqrfqqusbgoyclvpczg`, migrations `0001`–`0008`)
- **Autonomous Intelligence Engine (`XAI_API_KEY`)**:
  - Live public X research via `POST https://api.x.ai/v1/responses` (`x_search`: `x_keyword_search`, `x_semantic_search`, `x_user_search`, `x_thread_fetch`) with `tool_choice: "required"`, single-turn adaptive depth (`maxTurns: 1`), `query_dedupe_ledger`, and strict JSON Schema outputs
  - Multi-step intent planning, shared semantic research caching (`research_semantic_cache`), database-first sufficiency gating, zero-AI pre-filtering, semantic relevance gating, adaptive query refinement, report synthesis, content opportunity generation, and original content creation via `POST https://api.x.ai/v1/chat/completions` (`grok-4.20-0309-non-reasoning`)

## 2. Scheduled Autonomous Cron Endpoints (`vercel.json`)
All cron routes validate `Authorization: Bearer <CRON_SECRET>` using constant-time comparison:
- `GET /api/cron/agents` (`0 */6 * * *`): Rotates across autonomous background intelligence missions (`trending_now`, `content_opportunities`, `controversial_discussions`) with a 5.5h freshness guard to keep homepage briefings fresh (`~$0.35–$0.50/day`).
- `GET /api/cron/discover` (`30 */6 * * *`): Schedules up to 2 demand-prioritized (`user_search_gap`) & yield-weighted English topic discovery queries (skipping `query_dedupe_ledger` cooldowns) plus bounded 6-post fresh metric refreshes (`~$0.40/day`).
- `GET /api/cron/worker` (`*/30 * * * *`): Leases bounded durable Postgres jobs (`FOR UPDATE SKIP LOCKED`) with jittered retries and dead-letter handling (`$0` when queue empty).
- `GET /api/cron/compliance` (`0 4 * * *`): Daily 24h-SLA compliance verification via `x_thread_fetch` and tombstone propagation for deleted/protected content.
- `GET /api/cron/alerts` (`0 14 * * *`): Daily opt-in saved search digests (when `EMAIL_API_KEY` is configured).

## 3. Admin Operations (`/admin`)
Protected by server-side admin role authorization (`ADMIN_EMAILS=info@superstarseo.com`):
- **Emergency Stop** & **Collection Master Switch**
- **Live Controls**: `Grok Smoke Test`, `Run Intelligence Agent`, `Queue Discovery`, `Run Worker Batch`
- **Administrative Cost Intelligence Dashboard (`/api/admin/cost-intelligence`)**: Total spend (strictly separating **Provider-Reported** `cost_in_usd_ticks` from **Estimated** costs), daily/weekly/monthly spend, projected monthly spend, cost per user/session/agent/unique post/unique creator, breakdowns by model & operation, cache hit rates, and duplicate retrieval rates — with zero arbitrary spending blocks.
- **Compliance Tombstones**: Immediate post/profile tombstone propagation with audit log

## 4. Incident Playbooks
- **xAI Credits Exhausted (`402` or credit-depleted `403`)**: Workers halt cleanly (`CREDITS_EXHAUSTED`), log `xai_credits_exhausted_halt`, and prompt owner to replenish credits at `https://console.x.ai`.
- **Rate Limit (`429`)**: Automatic `Retry-After` + jittered exponential backoff.
