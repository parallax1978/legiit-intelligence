# Legiit Intelligence — Operations Runbook

## 1. Architecture Overview
- **Frontend & API**: Next.js 15 App Router deployed on Vercel (`https://legiit-intelligence.vercel.app`)
- **Database & Auth**: Supabase Postgres 17 + RLS + Auth (`tlqrfqqusbgoyclvpczg`)
- **Live X Data & AI Engine**: First-party xAI Grok API (`https://api.x.ai`, `XAI_API_KEY`, model `grok-4.20-0309-non-reasoning`)
  - Discovery, creator lookup, timelines, and metric refreshes via `POST /v1/responses` with native `x_search`
  - Natural-language search translation, grounded synthesis, topic classification, and qualitative creator assessments via `POST /v1/chat/completions`

## 2. Scheduled Cron Jobs (`vercel.json`)
All cron routes validate `Authorization: Bearer <CRON_SECRET>` using constant-time comparison:
- `GET /api/cron/discover`: Seeds/schedules yield-weighted English topic discovery queries and fresh post metric refreshes (`x_thread_fetch`).
- `GET /api/cron/worker`: Leases up to 3 durable Postgres jobs (`FOR UPDATE SKIP LOCKED`) with jittered retries and dead-letter handling.
- `GET /api/cron/compliance`: Verifies active posts via `x_thread_fetch` and propagates tombstones for deleted/protected content.
- `GET /api/cron/alerts`: Dispatches opt-in saved search email digests (when `EMAIL_API_KEY` is configured).

## 3. Admin Operations (`/admin`)
Protected by server-side admin role authorization (`ADMIN_EMAILS=info@superstarseo.com`):
- **Emergency Stop**: Immediately halts all workers and disables collection.
- **Collection Master Switch & Data-Use Rights Gate**: Owner toggles live xAI Grok collection.
- **Live Controls**: `Grok Smoke Test`, `Queue Discovery`, `Run Worker Batch`.
- **Spend & Efficiency Telemetry**: Real-time breakdown of xAI `x_search` spend vs. Grok AI spend directly from `usage.cost_in_usd_ticks`, plus duplicate rate and queue depth.
- **Compliance Tombstones**: Propagate post or profile deletions immediately with audit trail.

## 4. Incident Playbooks
### xAI Credits Exhausted (`HTTP 402` or credit-depleted `403`)
1. Worker catches non-retryable `ProviderError(code="CREDITS_EXHAUSTED")`, halts the batch cleanly, writes `xai_credits_exhausted_halt` to `audit_events`, and sends an ops alert if email is configured.
2. Owner adds credits or raises spending limit at `https://console.x.ai`.
3. Retry any dead-letter jobs from `/admin` or trigger `Run Worker Batch`.

### Rate Limit (`HTTP 429`)
- Handled automatically with `Retry-After` + jittered exponential backoff in `runBoundedWorkerBatch`.
