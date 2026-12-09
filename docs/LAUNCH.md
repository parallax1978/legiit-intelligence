# Launch Gates & Mandatory Acceptance Tests — Legiit Intelligence

These were the original acceptance criteria. See [the current release gates](RESEARCH_RELEASE.md).

## Architecture & Launch Gates
1. **xAI Grok Exclusive Engine (`XAI_API_KEY`)**: All live X discovery (`api.x.ai/v1/responses` + `x_search`) and agentic intelligence analysis (`api.x.ai/v1/chat/completions`) run solely on xAI Grok with zero Official X API (`api.x.com`, `X_BEARER_TOKEN`) or OpenAI dependencies.
2. **Self-Expanding Database (`0001`–`0007`)**: All 34 Postgres tables live on Supabase with RLS enabled on every table (`research_sessions`, `research_turns`, `intelligence_briefings`, `user_business_profiles` plus core index, scoring, queue, and compliance tables).
3. **Autonomous Multi-Step Research Pipeline**: Intent planning -> DB knowledge reuse -> multi-query live `x_search` -> strict semantic relevance filtering (rejecting irrelevant/tangential posts before ranking) -> automatic refinement on thin/low-quality hits -> deduplication & DB persistence -> adaptive structured intelligence report -> conversational multi-turn continuity -> original content generation.
4. **Autonomous Background Intelligence Agents**: Scheduled via Vercel Cron (`/api/cron/agents`, `/api/cron/discover`, `/api/cron/worker`) and Admin controls to continuously generate live intelligence briefings and expand the database without user initiation.
5. **Research-First Branded UX**: Legiit brand design (`Inter`, `#8A12DC`, `#EB47AC`, `#101828`, `#FFFFFF`, official Legiit logo), natural-language primary interface, immediately useful live homepage briefings, shareable research reports (`/research/[slug]`), natural-language business personalization, and secondary explore tools. Deferred platforms (`Facebook`, `Instagram`, `TikTok`, `YouTube`) visibly `In Development`. Zero billing.

## 12 Mandatory End-to-End Acceptance Tests (Evaluated on Real Research Quality)
- **TEST 1 (Strict Relevance — SEO)**: Search for SEO and verify genuinely relevant SEO findings with zero unrelated gardening, generic marketing, or hashtag-spam content.
- **TEST 2 (Controversial AI Discussions)**: Discover current controversial discussions about AI autonomously without manually supplied creators.
- **TEST 3 (Recurring Themes)**: Identify recurring themes across multiple independent real X sources.
- **TEST 4 (Content Opportunities)**: Generate original business-aligned content opportunities supported by real canonical source material (with topic, audience, hook, format, rationale, lifecycle stage, and source URLs).
- **TEST 5 (Unknown Creator Discovery)**: Discover previously unknown relevant creators automatically during research.
- **TEST 6 (Multi-Turn Conversation)**: Complete a multi-turn research conversation preserving session context, findings, and sources (including generating original platform-adapted posts from prior findings).
- **TEST 7 (Automatic Query Refinement)**: Automatically detect weak/low-relevance initial results and execute a refined follow-up search round.
- **TEST 8 (Autonomous Background Agents)**: Execute background intelligence agents without user initiation and verify generated live briefings + newly persisted findings.
- **TEST 9 (Self-Expanding Persistence & Reuse)**: Verify permitted findings persist to Supabase and are actively reused in subsequent research sessions.
- **TEST 10 (Graceful Handling of Unavailable Metrics)**: Deliver high-value intelligence with clearly labeled `Unavailable` metrics and separated AI assessments when exact numerical stats are missing.
- **TEST 11 (Zero-Setup New User Value)**: Verify a brand-new user / visitor gets immediate actionable intelligence on `/` without configuring watchlists, competitors, or keywords.
- **TEST 12 (Zero Official X API Dependency)**: Verify codebase, env, health endpoint, and runtime have zero mandatory dependency on `api.x.com`, `X_BEARER_TOKEN`, or official X OAuth credentials.
