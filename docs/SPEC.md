# Product Specification — Legiit Intelligence

## 1. Core Product Identity
**Legiit Intelligence** is an autonomous, AI-powered social media intelligence and research platform (English only, free launch, zero billing). It eliminates the manual labor of discovering what content performs well, understanding why it performs well, and deciding what original content to create next.

- **Not a directory or generic analytics dashboard**: Traditional search filters, creator directories, and watchlists exist strictly as secondary tools. The primary experience is a **natural-language, conversational autonomous research engine** paired with an **immediately useful live intelligence feed**.
- **Self-expanding knowledge base**: Supabase Postgres stores permitted verified posts, creators, scores, sessions, and autonomous intelligence briefings so every research run enriches future research.
- **Platform status**: X is live via the **xAI Grok API (`api.x.ai` + native `x_search`)**. Facebook, Instagram, TikTok, and YouTube are visibly marked **In Development** and disabled by feature flags.

## 2. Exclusive xAI Grok Intelligence Engine (`XAI_API_KEY`)
The official X API (`api.x.com`, `X_BEARER_TOKEN`, X OAuth 2.0) and separate OpenAI dependencies are permanently excluded.
- **Live X Discovery (`POST /v1/responses` + `x_search`)**: Multi-query discovery (`x_keyword_search`, `x_semantic_search`), creator lookups (`x_user_search`), creator timelines (`allowed_x_handles`), and metric refreshes (`x_thread_fetch`) with `tool_choice: "required"`, strict JSON Schema structured outputs, fetch-count validation, and `url_citation` ID grounding.
- **Agentic Research & Analysis (`POST /v1/chat/completions`, `grok-4.20-0309-non-reasoning`)**: Intent interpretation, query strategy, semantic relevance gating, adaptive refinement, theme/hook/narrative synthesis, content opportunity recommendations, original content creation, and multi-turn conversation continuity.

## 3. Multi-Step Autonomous Research Pipeline
Every substantial natural-language research request runs an adaptive multi-step workflow:
1. **Intent & Strategy Planning**: Parse objective, entities, synonyms, strict inclusion/exclusion criteria, and adaptive output sections; incorporate conversation history and optional user business context.
2. **Database Knowledge Reuse**: Query existing verified posts/creators in Supabase for immediate signal.
3. **Multi-Query Live `x_search` Execution**: Run targeted Grok `x_search` queries across diverse angles.
4. **Non-Negotiable Semantic Relevance Gate**: Score every candidate (`central`, `supporting`, `tangential`, `irrelevant`) against the user's true subject & objective; **reject irrelevant/tangential posts before performance ranking**.
5. **Adaptive Refinement Loop**: If accepted high-relevance results are thin or reveal promising sub-topics/creators, automatically rewrite queries and execute a follow-up `x_search` round rather than returning weak results.
6. **Deduplication, Persistence & Follow-Up Leads**: Deduplicate by `(platform_id, external_id)`, persist verified public findings & discovered creators into Supabase, and queue bounded background follow-up leads.
7. **Adaptive Intelligence Report**: Produce only the sections relevant to the user's question (Executive Summary, Key Discoveries, Emerging Topics, Recurring Narratives, Winning Hooks, Controversial Opinions, Audience Frustrations, Frequent Questions, Formats, Notable/Unknown Creators, Performance Evidence & Why It Works, Actionable Content Opportunities, Original Content Ideas, Verified Source Links).
8. **Strict Fact vs. AI Separation**: Observed numbers and source URLs are clearly labeled as verified evidence; missing metrics stay `NULL` / `Unavailable`; AI explanations and opportunities are explicitly labeled as AI assessments.

## 4. Conversational Research & Content Opportunity Engine
- **Multi-turn persistent sessions** (`/research`, `/research/[slug]`): Preserves prior findings, sources, and context across follow-up prompts ("Which of these appeal most to small business owners?", "Investigate the third topic further", "Give me 10 original Facebook posts based on this research").
- **Shareable intelligence reports**: Every session has a shareable URL (`/research/[slug]`) supporting viral distribution.
- **Natural-language business personalization**: Users describe their business, audience, interests, and objectives in plain English (no manual keyword or watchlist configuration).
- **Content Opportunity Engine & Original Content Generator**: Evaluates verified audience discussions against the user's business and outputs structured opportunities (`proposedTopic`, `intendedAudience`, `suggestedHook`, `recommendedFormat`, `whyOpportunityExists`, `supportingResearch`, `supportingSourceUrls`, `lifecycleStage: emerging | established | declining`) plus one-click original post/thread/script generation (never blindly rewriting someone else's viral post).

## 5. Immediately Useful Homepage & Autonomous Background Agents
- **Homepage (`/`)**: Prominent natural-language research hero + inline plain-English business personalization + live autonomous intelligence feed (Trending Right Now, Emerging Topics, Actionable Content Opportunities, Interesting Conversations, Recent Exceptional Posts, Growing Narratives).
- **Background Intelligence Agents (`/api/cron/agents` + durable Postgres job queue)**: Continuously run without user initiation to discover emerging topics, monitor narratives, identify winning hooks, scout unknown creators, follow up on research leads, and refresh live homepage briefings.

## 6. Deterministic Metrics (Preserved Without Blocking Intelligence)
- Retains reproducible Engagement, Engagement Rate, Outlier Score, Velocity, Acceleration, and Creator Grade calculations (`v1.0.0`) whenever verified numerical snapshots exist.
- Never blocks research when exact numbers are unavailable — marks unavailable metrics transparently and continues delivering high-signal qualitative intelligence grounded in verified source posts.

## 7. Security, Compliance, Growth & Acceptance Criteria
- Free public launch, zero billing/Stripe, Supabase Auth, Postgres RLS on all tables (including `research_sessions`, `research_turns`, `intelligence_briefings`, `user_business_profiles`), server-side admin RBAC (`ADMIN_EMAILS=info@superstarseo.com`), 24h tombstone deletion propagation, scoped REST/MCP APIs, referral attribution, and public profile grader (`/grader`).
- Must pass **all 12 mandatory live end-to-end research acceptance tests** evaluated on real research quality using live xAI Grok data.
