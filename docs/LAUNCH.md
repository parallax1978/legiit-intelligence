# Implementation and Launch Gates — xAI Grok Architecture

1. Inspect current xAI documentation (`https://docs.x.ai/developers/tools/x-search`) and empirically verify what `api.x.ai/v1/responses` (`x_search`) and `api.x.ai/v1/chat/completions` retrieve. Record verified fields, unavailable fields (`NULL`), latency, and actual costs in `docs/XAI_GROK_CAPABILITIES.md`. Implement a bounded live smoke test (`pnpm smoke:x`).
2. Scaffold repository, CI, env validation (`XAI_API_KEY`), migrations (`0001`–`0006`), RLS on all 30 tables, and Supabase Auth. Implement `XaiGrokProvider`, durable Postgres jobs, usage ledger (`cost_in_usd_ticks`), idempotent ingestion, and deletion tombstones. Run unit and integration tests.
3. Implement search, deterministic scoring, creator/topic/post pages, public trending feed, live on-demand Grok Profile Grader with clearly separated `AI Assessment (Grok)`, tracked own-handle benchmarking, saved items, referrals, read-only REST/MCP APIs, and admin controls. Mark deferred platforms (`Facebook`, `Instagram`, `TikTok`, `YouTube`) visibly `In Development` without fabricated results.
4. Deploy to Vercel + Supabase; run Playwright browser tests at desktop (`1280x800`) and mobile (`390x844`) widths. Verify RLS tenant isolation, secret hygiene, prompt-injection neutralization, SQLi/XSS protection, duplicate ingestion prevention, cron authorization, and deletion propagation.
5. Verify live production health, live Grok `x_search` ingestion, live search, live Grok AI Research Assistant, live Grader, and CI green. If the owner's xAI account exhausts credits, halt cleanly and prompt the owner to replenish credits at `https://console.x.ai`.

## Acceptance Criteria
- Fresh real English X posts retrieved via xAI Grok `x_search` visible with valid canonical `https://x.com/.../status/...` URLs.
- Keyword, topic, creator, and metric filter results match database records accurately.
- Unknown authors discovered automatically; repeated ingestion does not duplicate posts.
- Scheduled cron endpoints (`/api/cron/discover`, `/api/cron/worker`, `/api/cron/compliance`, `/api/cron/alerts`) run headlessly without browser sessions.
- Deterministic metrics and scores reproduce from snapshots; unobserved values stay `NULL` / `Unavailable`; qualitative Grok AI assessments are visibly distinguished from verified metrics.
- Admin console & APIs inaccessible to normal/anonymous users; zero private data or secrets exposed.
- Future platforms visibly `In Development`; zero billing/Stripe code; zero runtime fixtures; zero `api.x.com` / `X_BEARER_TOKEN` / OpenAI mandatory dependencies.
- Desktop + mobile E2E green; GitHub CI green.

## Owner Setup
Provide GitHub repo access, Vercel project access, Supabase project access, `XAI_API_KEY` (from `https://console.x.ai`), optional custom domain, and optional Resend `EMAIL_API_KEY` for opt-in alerts. Never commit secrets. Owner manages xAI credits/spending directly.
