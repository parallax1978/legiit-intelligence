# Legiit Intelligence — Implementation & Launch Checklist

## Core Product Architecture: Autonomous AI Social Intelligence Engine
- [x] **Permanent Product Direction & Docs Updated**: `AGENTS.md`, `docs/SPEC.md`, `docs/LAUNCH.md`, `docs/START.md`, `docs/RUNBOOK.md`, `docs/X_PROVIDER_RIGHTS.md`, `docs/XAI_GROK_CAPABILITIES.md`, `README.md`, `.env.example`.
- [x] **Exclusive xAI Grok API (`api.x.ai`, `XAI_API_KEY`)**: Permanently removed all Official X API (`api.x.com`, `X_BEARER_TOKEN`, X OAuth 2.0) and OpenAI dependencies; verified by static unit guard (`tests/unit/security.test.ts`).
- [x] **Self-Expanding Supabase Database (`0001`–`0007`)**: 34/34 public tables live with Postgres RLS enabled on all 34 tables (`research_sessions`, `research_turns`, `intelligence_briefings`, `user_business_profiles`, plus core index, metrics, scoring, jobs, and compliance tables).
- [x] **Multi-Step Autonomous Grok Research Engine (`src/lib/intelligence/engine.ts`)**:
  - Intent planning & domain query strategy (incorporating conversation history & natural-language business profile)
  - Database knowledge reuse (`reusedDbCount`) before live calls
  - Parallel multi-query Grok `x_search` (`tool_choice: "required"`, strict JSON Schema structured outputs, `url_citation` ID grounding, `x_posts_fetched`/`x_users_fetched` validation)
  - Non-negotiable Semantic Relevance Gate rejecting tangential/off-topic/hashtag-spam posts BEFORE performance ranking
  - Automatic adaptive refinement round when initial results are thin or low-quality
  - Deduplicated persistence to Supabase + automatic discovery of new creators + background follow-up lead queueing
  - Adaptive structured intelligence report clearly distinguishing Observed Facts/Metrics from AI Assessments
  - Multi-turn conversational session continuity (`/research`, `/research/[slug]` shareable reports)
- [x] **Content Opportunity Engine & Original Content Generator (`src/lib/intelligence/content-generator.ts`)**: Generates business-aligned opportunities (topic, audience, hook, format, rationale, supporting research, lifecycle stage, source links) and original X/Facebook/LinkedIn posts & video scripts.
- [x] **Autonomous Background Intelligence Agents (`src/lib/intelligence/agents.ts`, `/api/cron/agents`)**: Scheduled via `vercel.json` and Admin controls to continuously generate live homepage briefings (`trending_now`, `content_opportunities`, `controversial_discussions`) and investigate follow-up leads without user initiation.
- [x] **Research-First Branded UI (`Legiit-Brand-Guidelines-2026.png`)**: Prominent natural-language research hero, inline plain-English business personalization, immediately useful live homepage briefings, conversational multi-turn workspace, and secondary explore tools (`/search`, `/trending`, `/topics`, `/grader`, `/leaderboards`, `/developers`). Deferred platforms (`Facebook`, `Instagram`, `TikTok`, `YouTube`) visibly `In Development`. Zero billing/Stripe.
- [x] **Local Build & Automated Suite**: `tsc --noEmit`, `eslint .`, `vitest run` (21/21 passed), `next build` clean.

## Live Production Verification & 12 Mandatory Acceptance Tests
- [ ] Deploy autonomous intelligence engine build to `https://legiit-intelligence.vercel.app` & verify GitHub CI green
- [ ] Execute & verify all 12 mandatory live end-to-end research acceptance tests (`scripts/acceptance-12-tests.ts`) on live Grok data
- [ ] Run Playwright desktop (`1280x800`) & mobile (`390x844`) E2E against live production URL
