# Legiit Intelligence — Implementation & Launch Checklist

## Gate 1: Provider Docs, Data Rights & Smoke Test
- [x] Inspect official X API v2 docs (`api.x.com/2`), rate limits, OAuth 2.0 PKCE, usage endpoints, and data-use rights (`docs/X_PROVIDER_RIGHTS.md`)
- [ ] Obtain owner X API v2 Bearer Token and verify rights acknowledgment
- [ ] Run bounded live X API v2 smoke test (`pnpm smoke:x`) and record unique usable records, missing metrics %, pagination, latency, and cost

## Gate 2: Core Infrastructure, Database, Auth & Provider Adapter
- [x] Repository scaffold (Next.js App Router, strict TypeScript, Tailwind CSS v4, ESLint, Vitest, Playwright, GitHub Actions CI)
- [x] Environment validation (`src/lib/env.ts`) without secret exposure
- [x] Complete SQL migrations (`supabase/migrations/0001..0004`) with all required tables, GIN full-text search, optional pgvector, RLS policies, atomic job leasing, quota enforcement, and deletion tombstones
- [x] Seed 5 platforms (X active; Facebook/Instagram/TikTok/YouTube In Development), 100 broad English topics, feature flags, and safe default `collection_enabled=false`
- [x] Replaceable provider adapter interface + Official X API v2 client (`api.x.com/2`) with rate-limit handling, 429/402 handling, `lang:en` enforcement, compliance checks, and usage reconciliation
- [x] Official X OAuth 2.0 PKCE (`S256`) flow, AES-256-GCM token encryption, refresh token rotation, revocation, and isolated private analytics
- [x] Durable job queue worker, autonomous discovery scheduler, idempotent ingestion pipeline, and 24h deletion/tombstone propagation
- [x] Deterministic scoring engine (`v1.0.0`) with strict edge-case handling (null vs zero, >=10 samples, age-matched/provisional fallback, zero-denominator unavailable, velocity/acceleration correction flags, topic trend caveats, creator growth)

## Gate 3: Application Experience, AI Research, Growth, API/MCP & Admin
- [x] Branded light/dark responsive UI (Inter Regular, `#8A12DC`, `#EB47AC`, `#101828`, `#FFFFFF`, purple-to-pink gradient, English only)
- [x] Extracted official Legiit logo lockup & gradient chevron (light & dark variants) from supplied `Legiit-Brand-Guidelines-2026.png` into `public/brand/` without altering the Legiit mark
- [x] Search-first homepage, full `/search` workbench with all filters, sorting, cursor pagination, and honest empty/coverage states
- [x] Public `/trending`, `/topics`, `/topics/[slug]`, `/creators/[username]`, `/posts/[id]` with canonical X URLs, timestamped metric history, and conditional SEO indexing/sitemap
- [x] OpenAI grounded research assistant (read-only validated filter translation, citation grounding, prompt-injection defense, hash-cached topic classification)
- [x] Growth features: free `/grader`, creator reports, shareable SVG/OG achievement cards, `/leaderboards`, `/request-creator`, `/referrals`
- [x] Authenticated workspace: `/auth/*`, `/saved` (saved searches, bookmarks, watchlists, opt-in alerts), `/account` (X OAuth, isolated own-account analytics, scoped API tokens, quotas, account deletion)
- [x] Future platforms (`/platforms`) visibly marked `In Development` with zero fabricated data
- [x] Scoped REST API (`/api/v1/*`) and read-only MCP endpoint (`/api/mcp`) with hashed tokens, quotas, attribution, and redistribution gate
- [x] Role-protected `/admin` operations console (collection switch, emergency stop, rights flag, concurrency/refresh policy, feature flags, quotas, jobs/DLQ, provider health, usage reconciliation, deletion propagation, smoke test, audit logs)
- [x] Transactional email integration (Resend) for opt-in saved search alerts and operational anomaly alerts
- [x] Zero billing/payments/checkout/Stripe code anywhere
- [x] Automated unit & integration tests (Vitest) and browser tests (Playwright desktop + mobile)

## Gate 4: Staging Deployment & Verification
- [ ] Provision/connect Supabase staging & production projects and apply migrations
- [ ] Deploy preview to Vercel with staging credentials
- [ ] Run Playwright desktop & mobile verification against deployed staging URL
- [ ] Verify rate limits, tenant isolation, RLS, secret safety, prompt injection defense, SQLi/XSS safety, duplicate prevention, cursor pagination, emergency stop, and deletion propagation live

## Gate 5: Production Deployment & Launch
- [ ] Configure production Supabase, Vercel env vars, domain, DNS, Auth callbacks, X OAuth callback, Cron secret, and Resend sender domain
- [ ] Verify `/api/health`, live auth sign-up, search on real X data, scheduled cron jobs running without browser, and OAuth status
- [ ] Owner reviews rights & enables production collection
- [ ] Deliver production URL, commit hash, migration list, test evidence, actual spend, known limitations, and runbook sign-off
