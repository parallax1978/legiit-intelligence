# Legiit Intelligence

**Autonomous, AI-powered social media intelligence & research platform** — built on the **xAI Grok API (`api.x.ai` + native `x_search`)**, **Supabase Postgres 17**, and **Next.js 15** on **Vercel**.

**Live Production URL**: https://legiit-intelligence.vercel.app

## What Legiit Intelligence Does
Instead of making you manually track competitors, scroll through raw post feeds, or configure watchlists, Legiit Intelligence runs an **autonomous multi-step Grok research engine**:
1. **Natural-Language Primary Interface**: Ask complex research questions (*"What controversial opinions about AI are going viral right now?"*, *"Find SEO topics generating unusually high engagement this week"*, *"I run an SEO marketplace targeting business owners — what should I post today?"*).
2. **Multi-Step Agentic Investigation**: Interprets intent -> checks prior verified DB knowledge -> runs multi-query live Grok `x_search` -> enforces a **non-negotiable semantic relevance gate** (rejecting hashtag spam and off-topic posts before ranking) -> automatically refines weak searches -> discovers previously unknown creators -> deduplicates & expands the database -> synthesizes an adaptive intelligence report with supporting canonical `x.com` source links.
3. **Conversational Follow-Ups**: Continue investigating in multi-turn sessions (`/research`, `/research/[slug]` shareable reports), drill into subtopics, find smaller creators, or turn verified research directly into original X threads, Facebook posts, LinkedIn posts, or short-form video scripts.
4. **Immediately Useful Homepage & Autonomous Background Agents**: Background intelligence agents continuously scout emerging topics, recurring hooks, controversial discussions, and content opportunities on schedule so every visitor and new user gets live actionable intelligence with zero setup.
5. **Verified Facts vs. AI Assessments**: Preserves deterministic scoring (`v1.0.0`) wherever numerical metrics exist, labels unobserved metrics strictly as `Unavailable` (never fabricated), and visually separates observed facts from clearly badged AI interpretations.

## Architecture
- **Exclusive Provider (`XAI_API_KEY`)**: Zero Official X API (`api.x.com`) or OpenAI dependencies.
- **Free Public Launch**: Zero billing, payments, checkout, or Stripe. English only.
- **Deferred Platforms**: Facebook, Instagram, TikTok, and YouTube remain visibly marked **In Development** with zero fabricated results.
- **Security**: Postgres RLS across all 34 tables, server-side admin RBAC (`info@superstarseo.com`), SHA-256 scoped REST/MCP tokens, `<untrusted_post>` prompt-injection isolation, and 24-hour tombstone deletion propagation.
