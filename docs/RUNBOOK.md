# Legiit Intelligence — Operations Runbook

## 1. Architecture Overview
- **Web & API**: Next.js 15 App Router on Vercel (`https://legiit-intelligence.vercel.app`)
- **Self-Expanding Database & Auth**: Supabase Postgres 17 + RLS on all 36 tables (`tlqrfqqusbgoyclvpczg`, migrations `0001`–`0009`)
- **Autonomous Intelligence Engine (`XAI_API_KEY`)**:
  - Live public X research via `POST https://api.x.ai/v1/responses` (`x_search`: `x_keyword_search`, `x_semantic_search`, `x_user_search`, `x_thread_fetch`) with `tool_choice: "required"`, single-turn adaptive depth (`maxTurns: 1`), `query_dedupe_ledger`, and strict JSON Schema outputs
  - Multi-step intent planning, shared semantic research caching (`research_semantic_cache`), database-first sufficiency gating, zero-AI pre-filtering, semantic relevance gating, adaptive query refinement, report synthesis, content opportunity generation, and original content creation via `POST https://api.x.ai/v1/chat/completions` (`grok-4.20-0309-non-reasoning`)

## 2. Scheduled Autonomous Cron Endpoints (`vercel.json`)
All cron routes validate `Authorization: Bearer <CRON_SECRET>` using constant-time comparison. Scheduled endpoints check `system_settings.intelligence_policy` before calling xAI. Skipped checks incur no xAI spend. Frequency changes in `/admin` take effect without deployment:
- `GET /api/cron/agents` (`*/5 * * * *`, normally gated by `agentRefreshHours`, default `6h`): Rotates across autonomous briefings. Each missing briefing gets one initial attempt at least four minutes apart. Later attempts use the regular cadence. The job records its reservation in `system_settings.briefing_runtime_state_performance_v1`. Compare that timestamp and `audit_events` with the Vercel cron history to distinguish skipped, failed, and completed runs.
- `GET /api/cron/discover` (`30 * * * *`, gated by `discoveryIntervalHours`, default `6h`): Schedules public discovery queries prioritized by yield and rotation (`maxJobsPerCron`, `maxResultsPerSearch`) plus bounded fresh post metric refreshes (`freshRefreshMinutes`, `maxFreshPostsPerRefresh`).
- `GET /api/cron/worker` (`*/30 * * * *`): Leases bounded durable Postgres jobs (`FOR UPDATE SKIP LOCKED`) with jittered retries and dead-letter handling (`$0` when queue empty).
- `GET /api/cron/compliance` (`0 4 * * *`): Bounded daily compliance verification via `x_thread_fetch` and tombstone propagation.
- `GET /api/cron/alerts` (`0 14 * * *`): Daily opt-in saved search digests (when `EMAIL_API_KEY` is configured).

## 3. Admin Operations (`/admin`)
Protected by server-side admin role authorization (`ADMIN_EMAILS=info@superstarseo.com`):
- **Emergency Stop** & **Collection Master Switch**
- **Live Controls**: `Grok Smoke Test`, `Run Intelligence Agent`, `Queue Discovery`, `Run Worker Batch`
- **Administrative Cost Intelligence Dashboard (`/api/admin/cost-intelligence`)**: Total spend (strictly separating **Provider-Reported** `cost_in_usd_ticks` from **Estimated** costs), daily/weekly/monthly spend, projected monthly spend, cost per user/session/agent/unique post/unique creator, breakdowns by model & operation, cache hit rates, and duplicate retrieval rates — with zero arbitrary spending blocks.
- **Research Quality & Spend Controls (`intelligence_policy`)**: Live owner controls + presets (*Balanced Efficiency*, *Deep Intelligence*, *Aggressive Database Growth*) governing background research frequency, research depth, source requirements & DB reuse thresholds, and collection volume.
- **Compliance Tombstones**: Immediate post/profile tombstone propagation with audit log

## 4. Incident Playbooks
- **xAI Credits Exhausted (`402` or credit-depleted `403`)**: Workers halt cleanly (`CREDITS_EXHAUSTED`), log `xai_credits_exhausted_halt`, and prompt owner to replenish credits at `https://console.x.ai`.
- **Rate Limit (`429`)**: Automatic `Retry-After` + jittered exponential backoff.

## Account email and password recovery

Supabase Auth sends signup confirmation and password recovery messages. The app’s Resend API integration is for optional digests and operations alerts. Verify Auth delivery separately even if those messages already work.

In the Supabase project, enable email confirmation, configure custom SMTP with the approved sender domain, set the site URL to the app’s production origin, and allow the callback on production and approved staging origins. Check the SMTP provider’s sending-domain verification and delivery logs. Use a controlled inbox and no production credentials in local tests.

The application accepts Supabase’s PKCE code redirects in the browser that requested the link. For links that also work in a different browser, use the existing callback with token-hash templates. The app passes an `emailRedirectTo` or `redirectTo` URL containing `flow` and `next`. In the Supabase confirmation template, link to `{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=signup`. In the password recovery template, link to `{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=recovery`. Disable click tracking on these messages so the provider preserves link parameters. Keep template and SMTP credentials in Supabase settings.

On staging, verify account creation, delivery and resend, confirmation, redirect to the originally requested page, sign-in and sign-out, and password recovery through setting a new password. Verify the previous password fails and the new password works. Try used or expired links and confirm the app offers a fresh request. Confirm both same-browser and separate-browser behavior if deploying token-hash templates. These checks require an authorized test inbox and real Auth configuration.
