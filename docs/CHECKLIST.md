# Legiit Intelligence — Implementation & Launch Checklist

## Core Product Architecture: Autonomous AI Social Intelligence Engine
- [x] **Permanent Product Direction & Docs Updated**: `AGENTS.md`, `docs/SPEC.md`, `docs/LAUNCH.md`, `docs/START.md`, `docs/RUNBOOK.md`, `docs/X_PROVIDER_RIGHTS.md`, `docs/XAI_GROK_CAPABILITIES.md`, `README.md`, `.env.example`.
- [x] **Exclusive xAI Grok API (`api.x.ai`, `XAI_API_KEY`)**: Permanently removed all Official X API (`api.x.com`, `X_BEARER_TOKEN`, X OAuth 2.0) and OpenAI dependencies; verified by static unit guard (`tests/unit/security.test.ts`).
- [x] **Self-Expanding Supabase Database (`0001`–`0008`)**: 36/36 public tables live with Postgres RLS enabled on all 36 tables (`research_sessions`, `research_turns`, `intelligence_briefings`, `user_business_profiles`, `research_semantic_cache`, `query_dedupe_ledger`, plus core index, metrics, scoring, jobs, and compliance tables).
- [x] **Multi-Step Autonomous Grok Research Engine (`src/lib/intelligence/engine.ts`)**:
  - Shared Semantic Research Cache (`research_semantic_cache`) delivering `$0.00` hits for identical/equivalent fresh queries with isolated user sessions
  - Intent planning & domain query strategy (cached for fresh prompts; compact rolling 3-turn history)
  - Database-First Sufficiency Gate + Zero-AI deterministic noise pre-filter (`src/lib/intelligence/cache-utils.ts`) skipping live `x_search` when fresh verified multi-author evidence already exists
  - Query Deduplication Ledger (`query_dedupe_ledger`) + adaptive 1-query-first Grok `x_search` (`maxTurns: 1`, `tool_choice: "required"`, strict JSON Schema, `url_citation` ID grounding)
  - Non-negotiable Semantic Relevance Gate rejecting tangential/off-topic/hashtag-spam posts BEFORE performance ranking
  - Early stopping once `>= 5` relevant sources are verified; automatic Round 2 adaptive refinement when evidence is thin or low-quality
  - Deduplicated persistence to Supabase + automatic discovery of new creators + demand-driven `user_search_gap` leads
  - Adaptive structured intelligence report clearly distinguishing Observed Facts/Metrics from AI Assessments
  - Multi-turn conversational session continuity (`/research`, `/research/[slug]` shareable reports)
- [x] **Cost Intelligence & Owner-Configurable Controls (`docs/COST_AUDIT.md`, `/api/admin/cost-intelligence`, `/admin`)**:
  - Task-complexity model router (`src/lib/intelligence/model-router.ts`) defaulting to `grok-4.20-0309-non-reasoning`
  - Full token (`input`, `cached`, `output`, `reasoning`), `x_search` tool count, and `provider_reported` vs `estimated` USD cost telemetry
  - Live `/admin` **Research Quality & Spend Controls** (`src/lib/config/intelligence-policy.ts`, `IntelligencePolicyPanel`) + presets (*Balanced Efficiency*, *Deep Intelligence*, *Aggressive Database Growth*) governing background research frequency, research depth, source requirements & DB reuse thresholds, and collection volume — taking effect immediately without code deploys
  - Comprehensive Admin Cost Intelligence Dashboard with zero arbitrary spending blocks
- [x] **Content Opportunity Engine & Original Content Generator (`src/lib/intelligence/content-generator.ts`)**: Generates business-aligned opportunities (topic, audience, hook, format, rationale, supporting research, lifecycle stage, source links) and original X/Facebook/LinkedIn posts & video scripts.
- [x] **Autonomous Background Intelligence Agents (`src/lib/intelligence/agents.ts`, `/api/cron/agents`)**: Scheduled via `vercel.json` and Admin controls to continuously generate live homepage briefings (`trending_now`, `content_opportunities`, `controversial_discussions`) with 5.5h freshness guard.
- [x] **Research-First Branded UI (`Legiit-Brand-Guidelines-2026.png`)**: Prominent natural-language research hero, inline plain-English business personalization, immediately useful live homepage briefings, conversational multi-turn workspace, and secondary explore tools (`/search`, `/trending`, `/topics`, `/grader`, `/leaderboards`, `/developers`). Deferred platforms (`Facebook`, `Instagram`, `TikTok`, `YouTube`) visibly `In Development`. Zero billing/Stripe.
- [x] **Local Build & Automated Suite**: `tsc --noEmit`, `eslint .`, `vitest run`, `next build`.

## Live Production Verification & 12 Mandatory Acceptance Tests
- [ ] Deploy cost-optimized build + Admin Cost Intelligence Dashboard to `https://legiit-intelligence.vercel.app` & verify GitHub CI green
- [ ] Owner replenishes xAI API credits at `https://console.x.ai`
- [ ] Execute & verify all 12 mandatory live end-to-end research acceptance tests (`scripts/acceptance-12-tests.ts`) on live Grok data
- [ ] Run Playwright desktop (`1280x800`) & mobile (`390x844`) E2E against live production URL
