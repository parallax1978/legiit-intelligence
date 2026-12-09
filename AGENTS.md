# Project Rules — Legiit Intelligence

## Permanent Product & Architectural Direction (Supersedes All Prior Instructions)

### 1. Product Identity
- **Legiit Intelligence is an autonomous, AI-powered social media intelligence and research platform** — NOT a monitoring dashboard, competitor tracking tool, searchable post directory, or conventional analytics SaaS.
- The customer gets **actionable intelligence**: what content is performing well, why it is performing well, what patterns/narratives are emerging, and what original content to create next — without manually selecting competitors, hashtags, creators, or watchlists.
- The database (Supabase Postgres) is **self-expanding infrastructure** that stores permitted verified findings and accelerates subsequent research; it is not the user-facing product.

### 2. Exclusive xAI Grok Engine (`https://api.x.ai`, `XAI_API_KEY`)
- **The official X API (`api.x.com`, `X_BEARER_TOKEN`, `X_CLIENT_ID`, `X_CLIENT_SECRET`, X OAuth 2.0) and separate OpenAI dependencies are permanently removed.** Never reintroduce them or ask the owner for official X API credentials.
- Use **xAI Grok (`XAI_API_KEY`, default model `grok-4.20-0309-non-reasoning`)** for BOTH:
  - **Multi-step agentic live X discovery** via `POST https://api.x.ai/v1/responses` with native `x_search` (`x_keyword_search`, `x_semantic_search`, `x_user_search`, `x_thread_fetch`), `tool_choice: "required"`, and strict JSON Schema structured outputs.
  - **Intent planning, strict semantic relevance filtering, adaptive refinement, pattern synthesis, content opportunity analysis, original content generation, and multi-turn conversational research** via `POST https://api.x.ai/v1/chat/completions`.

### 3. Non-Negotiable Intelligence & Quality Standards
- **Natural-language primary interface**: Prominent multi-turn conversational research input as the central experience, backed by autonomous multi-step investigation (intent -> query strategy -> multi-query `x_search` -> strict semantic relevance gate -> adaptive refinement if results are weak -> deduplication & persistence -> adaptive structured intelligence report -> follow-up conversation continuity).
- **Strict semantic relevance before performance ranking**: Reject tangential or hashtag-stuffed off-topic content before ranking or synthesis. Ten genuinely relevant findings always beat 500 noisy posts.
- **Zero manual setup required**: Never require watchlists, competitor lists, manual creator selection, or hashtag configuration to get immediate actionable intelligence.
- **Zero fabricated data**: Never invent posts, handles, status IDs, or engagement numbers. Unobserved numerical metrics MUST remain `NULL` / `"Unavailable"`, and intelligence workflows MUST still succeed using verified evidence + clearly labeled qualitative AI assessments.
- **Clear Verified vs. AI separation**: Always visually and structurally distinguish verified observed facts/metrics from AI interpretations, explanations, and predictions.
- **Autonomous background intelligence agents**: Continuously discover emerging topics, recurring narratives, winning hooks, unknown creators, and content opportunities via durable Postgres jobs + scheduled cron, keeping the homepage immediately useful for every visitor and new user.
- **Zero billing / payments**: Free registration and public launch, zero Stripe/checkout/subscription code. English only.
- **Deferred platforms**: Facebook, Instagram, TikTok, and YouTube remain visibly marked **In Development**, disabled by feature flags, and never return fabricated results.
- **Brand, Security & Verification**: Follow `docs/BRAND.md` and `docs/Legiit-Brand-Guidelines-2026.png` (`Inter`, `#8A12DC`, `#EB47AC`, `#101828`, `#FFFFFF`, official unaltered Legiit logo). Enforce strict TypeScript, SQL migrations, Postgres RLS on all tables, server-side admin RBAC, zero exposed secrets, and verify ALL 12 mandatory real end-to-end research acceptance tests on production.
