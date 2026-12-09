# Legiit Intelligence — Live Production Verification & Cost Telemetry Report

These are historical measurements from the previous product version. See [the current release gates](RESEARCH_RELEASE.md) for live verification of the redesign.

- **Production URL**: `https://legiit-intelligence.vercel.app`
- **Engine**: Exclusive xAI Grok API (`https://api.x.ai`, model `grok-4.20-0309-non-reasoning`, native `x_search` via `/v1/responses` + structured analysis via `/v1/chat/completions`)
- **Active Policy Preset**: `Deep Intelligence` (`initialSearchQueries: 2`, `maxSearchTurns: 1`, `maxResultsPerSearch: 10`, `minVerifiedSources: 8`, `dbSufficiencyMinSources: 8`, `dbFreshnessHours: 48`, `semanticCacheTtlHours: 4`, `agentRefreshHours: 3`, `discoveryIntervalHours: 4`, `maxJobsPerCron: 4`, configurable live in `/admin`)
- **Verified Date**: `2026-12-09`
- **Database Coverage After Verification**: `678` active verified public English X posts, `529` active discovered creators, `3` live autonomous homepage briefings, `32` research sessions, `43` research turns, `46` deduplicated queries, `4` active cached reports (36/36 public tables RLS-enabled)

---

## 1. All 12 Mandatory Live Acceptance Tests (`scripts/acceptance-12-tests.ts`) — **12/12 PASSED**

Every test executed live against `https://legiit-intelligence.vercel.app` using real xAI Grok API data under the `Deep Intelligence` preset (zero fixtures, zero Official X API):

| Test | Requirement | Status | Live Production Evidence & Observed Metrics |
|---|---|---|---|
| **TEST 1** | Strict SEO relevance without unrelated noise | **PASS** | `11–12` verified central SEO posts (`@ianjcam` Google AEO/SEO guide, `@krudhrah` 2026 Local SEO checklist, `@bloggersarvesh` S-tier GBP ranking tactics, `@seo_bint_ejamil` competitor review mining); `9` off-topic posts filtered out before ranking. |
| **TEST 2** | Discover controversial AI discussions without manually supplied creators | **PASS** | `12` verified posts from `12` independent authors; headline *"AI Extinction Risks and Doomsday Debates Viral on X"* with clear dominant vs. contrarian viewpoints citing real `x.com` status URLs (`@sojulida`, `@grok`, `@Shahjees`). |
| **TEST 3** | Identify recurring themes across multiple independent sources | **PASS** | `2` multi-author recurring narratives backed by `4` independent authors (`@sojulida`, `@dave43law`, `@paulatgreid1`, `@lunaonexbt`) across `12` distinct voices. |
| **TEST 4** | Original content opportunities supported by real source material | **PASS** | `3` business-aligned SEO opportunities per run containing `proposedTopic`, `intendedAudience`, `suggestedHook`, `recommendedFormat`, `whyOpportunityExists`, `supportingResearch`, `lifecycleStage`, and verified `x.com` URLs. |
| **TEST 5** | Discover previously unknown relevant creators automatically | **PASS** | `11` relevant SEO creators surfaced automatically with zero watchlists or seed lists (including newly discovered `@krudhrah`, `@GamitSEO`, `@DylanOlivaGrows`, `@seo_bint_ejamil`, `@bloggersarvesh`). |
| **TEST 6** | Complete multi-turn research conversation preserving context | **PASS** | 3-turn session (`sessionId` preserved): Turn 1 discovered viral AI debates (`\$0.176`, `43.8s`) → Turn 2 adapted to SMB owners (`\$0.0112`, `17.4s`, *"AI Regulation & Job Displacement Controversy Resonates Most with Small Biz Owners"*) → Turn 3 generated `5` genuinely original Facebook posts in parallel (`\$0.0162`, `14.8s`, e.g. *"Why Strict AI Rules Hurt Small Biz More Than Big Tech"*). |
| **TEST 7** | Automatically refine an unsuccessful or low-quality initial search | **PASS** | Deliberately bad Round 1 query (`zxqv99182734 obscure gardening mulch`) returned `0` relevant results; engine automatically executed 2 complementary parallel Round 2 technical SEO queries (`fix Core Web Vitals increase rankings traffic` → `6/7` accepted; `technical SEO tips improve Google organic traffic` → `1/5` accepted), recovering `7` verified technical SEO posts in `47.4s` (`\$0.1137`). |
| **TEST 8** | Autonomous background research without user initiation | **PASS** | All `3` autonomous homepage briefings generated live via `/api/cron/agents` + `/api/cron/discover` & `/api/cron/worker` leased and completed durable Postgres jobs, growing live DB from `285 posts / 210 creators` → `678 posts / 529 creators`. |
| **TEST 9** | Persist permitted findings and reuse them in subsequent sessions | **PASS** | Follow-up SEO query (`What local SEO and Google ranking strategies are marketers debating this week?`) reused `6` fresh verified DB posts alongside `6` live posts (`12` total verified sources), cutting cost from `\$0.255` → `\$0.0927` (`-64%`) and latency from `59s` → `29s` (`-51%`). Subsequent equivalent queries hit shared semantic cache in `66–121ms` at `\$0.0000`. |
| **TEST 10** | Deliver useful research when exact metrics are unavailable (no fabrication) | **PASS** | Explicitly flagged `followers: Unavailable` across `12/12` posts and `"Views, likes, replies, reposts, and bookmarks unavailable for 8 of 12 posts"`, strictly separating Observed Facts from AI Interpretations with zero fabricated numbers. |
| **TEST 11** | New user obtains actionable intelligence immediately without configuring watchlists | **PASS** | Homepage (`/`) loads prominent natural-language hero, inline plain-English business personalization, `3` live autonomous intelligence briefings, `6` distinct recent shareable reports, and `6` recent original posts with zero setup required. |
| **TEST 12** | Zero mandatory dependency on official X API credentials | **PASS** | `/api/health` confirms `provider: "xai_grok"`, `xaiGrokConfigured: true`, zero `X_BEARER_TOKEN` / `xApiBearerConfigured` references; static guard passes in `tests/unit/security.test.ts`. |

---

## 2. Live Homepage Briefings Generated Under `Deep Intelligence`

| Briefing Type | Live Headline | Verified Sources | Discovered Creators | Actual Cost (Provider-Reported) | Latency |
|---|---|---|---|---|---|
| `trending_now` | *2026-2027 AI Agents Shift from Demos to Autonomous Business Infrastructure* | 12 | 11 | `\$0.248008` | `46.2s` |
| `content_opportunities` | *SEO Evolves into AEO/GEO: High-Engagement Debates & 2027 Opportunities* | 12 | 12 | `\$0.242264` | `50.2s` |
| `controversial_discussions` | *Entrepreneurship's Brutal Takes: VC Hate, Agency Scams, Algo Rage* | 8 | 8 | `\$0.195604` | `48.6s` |

---

## 3. Live Browser End-to-End UX Verification (`https://legiit-intelligence.vercel.app`)

Verified in an actual headless browser at desktop (`1440x900`) and mobile (`390x844`):

- **Homepage & Branding (`1440x900` & `390x844`)**: Official Legiit branding, zero console errors, zero `4xx`/`5xx` requests, zero horizontal overflow on mobile, all 3 live briefings + 6 distinct recent reports + 6 original posts (zero `RT @...` reposts) rendered cleanly.
- **Interactive Multi-Turn Research in UI**:
  - Personalization saved (`Marketing agency helping small business owners grow organically` / `Small business owners and agency founders`).
  - **Turn #1** (*"What content hooks are generating strong engagement among marketers and founders on X right now?"*): Finished in `45.9s` at `\$0.1466` actual provider-reported cost; returned `12` verified relevant sources (`6` off-topic rejected), `3` structured hook patterns, and `3` business-personalized opportunities with clickable `x.com` source URLs.
  - **Draft Original Content** button on Content Opportunity #1: Generated `3` original X drafts (`\$0.0073` actual cost, `14.6s`), e.g. *"My Founder Hook Tests: From 800 Reach to 14.2K"* with copy buttons and grounded rationale.
  - **Turn #2** via bottom conversational follow-up bar (*"Which of those hook styles would work best for a 45-second Facebook video targeting small business owners?"*): Finished in `15.1s` at `\$0.0118` actual cost; preserved Turn #1 context cleanly (*"Curiosity-Confession Hooks Dominate for 45s FB Videos to SMB Owners"*).
- **Secondary Routes Verified (`HTTP 200`, zero crashes)**:
  - Shareable report (`/research/[slug]`), `/platforms` (`Facebook`, `Instagram`, `TikTok`, `YouTube` visibly marked `In Development` with zero fabricated results), `/grader`, `/trending`, `/topics`, and `/admin` (unauthenticated visitors properly blocked with `Administrator Access Required`).

---

## 4. Verified Actual Provider-Reported Operating Costs (`Deep Intelligence` Preset)

All figures below come directly from xAI `usage.cost_in_usd_ticks` logged in Supabase `provider_usage` (`cost_source: "provider_reported"` or `"cached"` — zero speculative estimates):

| Operation | Actual Observed Cost | Observed Latency | Notes |
|---|---|---|---|
| **Fresh Deep Intelligence User Query** (2 parallel `x_search` + relevance gate + full report) | `\$0.1466 – \$0.2550` | `41s – 49s` | Includes automatic DB ingestion of `10–20` newly discovered posts & creators |
| **Hybrid DB-Reused User Query** (reusing verified Supabase posts + 1 live search) | `\$0.0927` | `29.0s` | `6` DB posts reused + `6` fresh live posts (`-64%` cost vs. cold query) |
| **Automatic Round 2 Refinement Recovery** (after failed/empty Round 1) | `\$0.1137` | `47.4s` | Parallel complementary Round 2 queries recovered `7` relevant posts |
| **Conversational Follow-Up Analysis Turn** (analyzing/adapting session findings) | `\$0.0112 – \$0.0118` | `15s – 17s` | Reuses verified session evidence without re-running `x_search` |
| **Conversational Turn Generating 5 Original Facebook Posts** | `\$0.0162 – \$0.0189` | `14.8s – 20.4s` | Parallelized synthesis + original content drafting |
| **Interactive "Draft Original Content" (3 posts from an opportunity)** | `\$0.0073` | `14.6s` | < 1 cent per 3 original drafts |
| **Repeat / Equivalent Query (Shared Semantic Cache Hit)** | `\$0.0000` | `66ms – 121ms` | Instant isolated session cloned from verified cached turn |
| **Single Autonomous Homepage Briefing Agent (`Deep Intelligence`)** | `\$0.1956 – \$0.2480` | `46s – 50s` | Refreshes per `agentRefreshHours` setting in `/admin` (`\$0.00` when skipped) |
| **Total Post-Refill Spend (all testing, 3 briefings, background worker runs & live browser session)** | `\$5.729809` | — | All-time cumulative project API spend including prior audit: `\$10.149189` |

---

## 5. Key Quality & Engineering Improvements Applied During Live Testing

1. **Explicit CamelCase Report Schema + Key Normalization (`src/lib/intelligence/engine.ts`)**: Fixed Grok skipping structured sections due to snake_case vs. camelCase mismatch; every live briefing and report now consistently populates `keyDiscoveries`, `recurringNarratives`, `winningHooks` / `controversialOpinions`, `notableCreators`, `performanceEvidence`, and `contentOpportunities` (with non-empty `supportingResearch` and word-safe truncation).
2. **Eliminated JSON Truncation & `x_search` Timeouts (`src/lib/intelligence/engine.ts`, `src/lib/providers/xai-grok/client.ts`)**: Raised structured JSON `maxTokens` headroom (`1100` / `2200` / `4500` / `4000`), capped verbatim `x_search` post streaming to `380` chars (cutting search latency ~50% and search cost ~40%), stripped web-search operators (`site:`, `after:`, `min_faves:`, `OR` chains) via `sanitizeXSearchQuery`, and parallelized original content drafting alongside report synthesis.
3. **Unlocked Supabase Full-Text DB Reuse (`src/lib/intelligence/engine.ts`)**: Corrected `search_tsv` → `search_vector` in `fetchExistingDatabaseCandidates`, immediately enabling verified DB reuse across sessions.
4. **Protected Topical Relevance From Arbitrary Metric Cutoffs**: Prevented intent planning and semantic relevance gating from rejecting genuinely on-topic posts with unobserved or early-stage metrics.
5. **Browser UX Polish**: Aligned `/api/intelligence/generate-content` daily allowances, deduplicated homepage recent report cards by title, excluded raw `RT @...` reposts from the homepage Knowledge Base showcase, updated post-login/signup redirect to `/`, and aligned Supabase Auth `site_url` to `https://legiit-intelligence.vercel.app`.
