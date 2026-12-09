# Legiit Intelligence

English-only X-first social research and outlier discovery platform powered by the **official X API v2** (`api.x.com/2`), **Supabase** (Postgres, Auth, RLS, full-text GIN, pgvector), **OpenAI**, **Resend**, and **Next.js App Router** (strict TypeScript + Tailwind CSS).

- **Live platform at launch:** X (Official API v2 + Official OAuth 2.0 PKCE)
- **Deferred platforms:** Facebook, Instagram, TikTok, and YouTube (visibly marked **In Development**, zero fabricated data)
- **Pricing model:** Free public launch with configurable quotas and referral research allowances (no billing, payments, checkout, or Stripe)

## Documentation
- [Product Specification](docs/SPEC.md)
- [Brand Guidelines Summary](docs/BRAND.md) & [Official Brand Guide PNG](docs/Legiit-Brand-Guidelines-2026.png)
- [Official X API v2 Rights & Rate Limits](docs/X_PROVIDER_RIGHTS.md)
- [Operations Runbook](docs/RUNBOOK.md)
- [Implementation & Launch Checklist](docs/CHECKLIST.md)

## Quick Commands
```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
pnpm smoke:x   # Requires X_BEARER_TOKEN and COLLECTION_ENABLED=true
```
