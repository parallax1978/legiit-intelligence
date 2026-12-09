# Product Specification — Legiit Intelligence

Product name: Legiit Intelligence. English interface and English indexed content only. Audience: content creators, marketers and business owners. X first; Facebook, Instagram, TikTok, YouTube marked In Development. Free public launch, no billing. Goal: search individual public posts and discover unknown creators, not manually configured competitor feeds.

## Permanent Provider Architecture (xAI Grok API)
The official X API (`api.x.com`, `X_BEARER_TOKEN`, X OAuth 2.0) and separate OpenAI API dependencies are **permanently removed** from the Legiit Intelligence architecture. Legiit Intelligence uses the **first-party xAI Grok API (`https://api.x.ai`) authenticated with `XAI_API_KEY`** exclusively for both live public X data acquisition (`POST /v1/responses` with native `x_search`) and AI research/analysis (`POST /v1/chat/completions`, default model `grok-4.20-0309-non-reasoning`).

## User experience
Responsive premium research interface, accessible light/dark themes, search-first homepage, public trending feed, topic and creator pages, post detail with original canonical `x.com` link and timestamped metrics. Search exact keywords and semantic topics; Grok natural-language assistant translates requests into validated read-only filters and cites actual indexed records. Filters: date, language, content format, original/reply/quote/repost, followers, views, likes, replies, reposts, bookmarks where available, engagement, outlier, velocity, acceleration. Sort and cursor paginate; saved searches, bookmarks, watchlists, opt-in alerts. Empty states distinguish no matches, insufficient coverage, pending collection and provider failure. Never fabricate results. Public SEO pages only for substantive real content, canonical URLs, sitemap, noindex thin pages. Registration, login, password reset, account deletion, privacy/terms reflecting actual processing. Public access rate-limited; signed-in users have configurable quotas, not paid tiers.

## Growth
Free public X username grader with on-demand live Grok `x_search` indexing, verified deterministic creator reports, clearly separated `AI Assessment (Grok)` qualitative content insights, shareable SVG achievement cards, public niche leaderboards, referral attribution, and configurable research allowances. Users request new creators; deduplicate and queue requests for Grok `x_search` indexing. Tracked own-handle workspace (`/account`) lets logged-in users link and refresh their own public X `@handle` via Grok `x_search` into an RLS-isolated workspace while honestly labeling non-public click metrics as `Unavailable`.

## Architecture
Next.js 15 App Router, strict TypeScript, Tailwind CSS, Vercel web/API/cron, Supabase Postgres/Auth/RLS/Queues, full-text GIN search and pgvector column, GitHub CI, Vitest and Playwright. Use bounded queue workers (`FOR UPDATE SKIP LOCKED`); never run unbounded loops in web requests.
- **Data Acquisition (`XaiGrokProvider`)**: Calls `POST https://api.x.ai/v1/responses` with `tools: [{ type: "x_search", ... }]`, `tool_choice: "required"`, and strict JSON Schema structured outputs across:
  - `x_keyword_search` / `x_semantic_search` for English topic discovery and post ingestion
  - `x_user_search` for live creator metadata (`followers_count`, `display_name`, `bio`, `verified_type`)
  - `allowed_x_handles` timeline retrieval for creator recent posts
  - `x_thread_fetch` for post metric refresh and compliance tombstone checks
- **Anti-hallucination & integrity**: Rejects responses where tool telemetry reports 0 fetched posts/users; cross-checks every returned post ID against `url_citation` annotations; keeps all unobserved metrics strictly `NULL`; records exact USD cost via `usage.cost_in_usd_ticks / 1e10`.
- **AI Intelligence (xAI Grok)**: Uses `POST https://api.x.ai/v1/chat/completions` (`XAI_API_KEY`) for natural-language filter translation, grounded synthesis with `<untrusted_post>` prompt-injection isolation, batch topic classification (cached by content hash/model/prompt version), and clearly separated qualitative creator content assessments. No LLM required for deterministic numeric metrics.
- **Modular Platform Registry**: Future adapters (`facebook`, `instagram`, `tiktok`, `youtube`) disabled by feature flags and visibly marked `In Development`.
- **Developer Interfaces**: REST API (`/api/v1/*`) with SHA-256 hashed scoped tokens and rate limits; read-only MCP endpoint (`/api/mcp`) with identical authorization and quotas.

## Data model
Migrations (`0001`–`0006`) for platforms, profiles (unique platform/external ID), posts (unique platform/external ID, author, text, format, language, published_at, canonical URL, deletion state), post_metrics (observed_at, nullable individual counts), profile_metrics, baselines, scores (version, sample size, confidence), topics, post_topics, discovery_queries, jobs, provider_usage, user_profiles, connected_accounts, private_account_metrics, saved_searches, bookmarks, alerts, referrals, API tokens, audit_events, feature_flags, deletion_requests. Store external IDs as strings; UTC timestamps; missing metrics NULL not zero. Enforce tenant isolation with RLS on all 30 tables; service role only server-side. Support 24-hour deletion propagation, tombstones and retention configuration.

## Autonomous discovery
Seed 100 broad English topics automatically, generate diverse query variants, schedule searches with date windows. Ingest unique posts, discover authors, enrich live follower counts via `x_user_search`, retrieve representative timelines, classify topics with Grok, and refresh fresh post metrics via `x_thread_fetch` for velocity/acceleration snapshots. Track query yield, duplication, freshness, diversity and exact xAI USD spend; allocate ~80% to high-yield queries and ~20% to exploration. Deduplicate jobs, lease with expiry, retry transient errors with jitter, dead-letter permanent failures, halt cleanly on xAI credit exhaustion (`402` or credit-depleted `403`).

## Scoring
Default engagement = likes + replies + reposts + quotes (non-overlapping); missing counts remain `NULL`, never mixed with zero. Outlier = observed performance / median of comparable same-author posts (prefer views when available, else engagement; provisional lifetime comparison clearly labeled when age-matched snapshots are unavailable; zero denominator => unavailable). Velocity = change in comparable metric / elapsed hours across snapshots; acceleration = difference in consecutive velocities / elapsed midpoint hours; corrections flagged, never silently clamped. Engagement rate = engagement/views; follower efficiency = engagement/followers. Topic trend compares equal windows of unique posts, independent creators and engagement. Versioned deterministic formulas (`v1.0.0`) with unit tests.

## Admin and operations
Role-protected admin dashboard (`/admin`, `ADMIN_EMAILS=info@superstarseo.com`): job status, queue depth, provider health, collection yield, duplicate rates, exact xAI `x_search` & AI spend, live `Grok Smoke Test`, `Queue Discovery`, `Run Worker Batch`, feature flags, user quotas, compliance tombstones, audit logs, and Emergency Stop. Owner manages xAI credits/spending directly at `https://console.x.ai` with no mandatory monetary caps.

Build all specified X and platform-independent features in one complete build, not a phased release. Other platform integrations alone are deferred. English only. Read `docs/BRAND.md` and `docs/Legiit-Brand-Guidelines-2026.png` before designing.
