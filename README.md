# Legiit Intelligence

English-first X social research, outlier discovery, trend tracking, creator grading, grounded AI research, and read-only REST/MCP developer APIs — powered exclusively by the **xAI Grok API (`api.x.ai` + native `x_search`)**, **Supabase**, and **Next.js 15** on **Vercel**.

**Live Production URL**: https://legiit-intelligence.vercel.app

## Architecture Highlights
- **Single First-Party Provider (`XAI_API_KEY`)**:
  - Live public English X discovery, creator profiles (`x_user_search`), creator timelines (`allowed_x_handles`), and post metric refresh (`x_thread_fetch`) via `POST https://api.x.ai/v1/responses` with `tool_choice: "required"` and strict JSON Schema structured outputs.
  - Natural-language search translation, grounded research synthesis, topic classification, and qualitative creator content assessments via `POST https://api.x.ai/v1/chat/completions` (`grok-4.20-0309-non-reasoning`).
  - Zero official X API (`api.x.com`) or OpenAI dependencies.
- **Zero Fabricated Data**: Missing/unobserved metrics stay `NULL` / `Unavailable`. Verified deterministic metrics (Engagement, Engagement Rate, Outlier Score, Velocity, Acceleration, Creator Grade) are strictly separated from clearly badged `AI Assessment (Grok)` blocks.
- **Free Public Launch (Zero Billing)**: No Stripe, checkout, or subscriptions anywhere. Configurable daily quotas and referral bonuses.
- **Multi-Platform Ready**: Facebook, Instagram, TikTok, and YouTube are visibly marked **In Development**, disabled by feature flags, and never return simulated results.
- **Security & Compliance**: Postgres RLS on all 30 tables, server-side admin RBAC, SHA-256 scoped API/MCP tokens, prompt-injection isolation (`<untrusted_post>`), and 24-hour tombstone deletion propagation.

## Quick Local Setup
```bash
pnpm install
cp .env.example .env.local
# Fill in Supabase keys + XAI_API_KEY
pnpm verify:all
COLLECTION_ENABLED=true pnpm smoke:x
```

## Documentation
- [AGENTS.md](AGENTS.md) — Permanent architectural rules
- [docs/SPEC.md](docs/SPEC.md) — Product & technical specification
- [docs/XAI_GROK_CAPABILITIES.md](docs/XAI_GROK_CAPABILITIES.md) — Empirically verified xAI Grok `x_search` capabilities
- [docs/BRAND.md](docs/BRAND.md) — Brand guidelines & tokens
- [docs/LAUNCH.md](docs/LAUNCH.md) — Launch & verification guide
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — Operations runbook
- [docs/CHECKLIST.md](docs/CHECKLIST.md) — Live implementation & verification checklist
