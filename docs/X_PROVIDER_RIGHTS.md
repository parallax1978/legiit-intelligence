# Official X API v2 — Provider Reference, Rate Limits & Data Rights Assessment

> **Status:** Gate 1 documentation verified against `docs.x.com` on 2026-12-08. Live smoke test pending owner X API credentials and explicit owner collection opt-in (`COLLECTION_ENABLED=true` + `rights_verified=true`).
> **Launch Provider:** `x_official` (`https://api.x.com/2`). No third-party Twitter API or scraper integrations are used at launch.

## 1. Official Endpoints & Documented Rate Limits

Source: `https://docs.x.com/x-api/fundamentals/rate-limits`

| Operation | Method & Endpoint | Per-App Limit | Per-User Limit | Pagination / Limits |
| :--- | :--- | :--- | :--- | :--- |
| Recent Search (last 7 days) | `GET /2/tweets/search/recent` | 450 / 15 min | 300 / 15 min | 10–100 results/req; 512 char query; `next_token`; `lang:en` requires standalone operator |
| Full-Archive Search (entitlement-gated) | `GET /2/tweets/search/all` | 1/sec, 300 / 15 min | 1/sec | 10–500 results/req; 1024 char query; Pay-per-use / Enterprise |
| Batch Post Lookup | `GET /2/tweets` | 3,500 / 15 min | 5,000 / 15 min | Up to 100 post IDs per request |
| Single Post Lookup | `GET /2/tweets/:id` | 450 / 15 min | 900 / 15 min | Single post |
| User Lookup by Username | `GET /2/users/by/username/:username` | 300 / 15 min | 900 / 15 min | Single profile |
| Batch User Lookup | `GET /2/users` | 300 / 15 min | 900 / 15 min | Up to 100 user IDs |
| Authenticated User Profile | `GET /2/users/me` | — | 75 / 15 min | OAuth 2.0 user context |
| User Post Timeline | `GET /2/users/:id/tweets` | 10,000 / 15 min | 900 / 15 min | Up to 3,200 most recent posts; `pagination_token` |
| User Mentions (related discovery) | `GET /2/users/:id/mentions` | 450 / 15 min | 300 / 15 min | Up to 100/req |
| Batch Compliance Jobs | `POST /2/compliance/jobs`, `GET /2/compliance/jobs/:id` | 150 / 15 min | — | Async compliance sync for deleted/protected/suspended posts & users |
| Usage Reconciliation | `GET /2/usage/tweets`, `GET /2/usage/credits` | 50 / 15 min | — | Daily post consumption & USD credit balance |
| Own-Account Analytics | `GET /2/tweets/analytics` + `non_public_metrics`/`organic_metrics` | 300 / 15 min | 300 / 15 min | `non_public_metrics`/`organic_metrics` cover last 30 days only; require author OAuth 2.0 user context |

### Rate-Limit Headers & Error Handling
- Standard headers parsed on every response: `x-rate-limit-limit`, `x-rate-limit-remaining`, `x-rate-limit-reset`, `x-app-limit-24hour-limit`, `x-app-limit-24hour-remaining`, `x-app-limit-24hour-reset`, `retry-after`.
- `429 Too Many Requests`: Honor `retry-after` first (avoids clock skew), fallback to `x-rate-limit-reset`, reschedule durable job with jitter.
- `402 Payment Required`: Pay-per-use credit balance exhausted. Halt batch cleanly, log anomaly in `provider_usage` and `audit_events`, do not retry infinitely.
- `403 Forbidden`: Access entitlement or protected resource error. Do not assume full-archive or private metrics entitlement; fail gracefully and record entitlement capability.

## 2. Official X OAuth 2.0 Authorization Code with PKCE

Source: `https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code`

- Authorize URL: `https://x.com/i/oauth2/authorize`
- Token URL: `https://api.x.com/2/oauth2/token`
- Revoke URL: `https://api.x.com/2/oauth2/revoke`
- Client Type: Confidential Web App (uses HTTP Basic auth with `X_CLIENT_ID:X_CLIENT_SECRET` at token endpoint).
- PKCE: Mandatory `S256` (`code_challenge` + `code_verifier`) plus cryptographic `state` verified server-side.
- Least-Privilege Read-Only Scopes: `tweet.read users.read offline.access` (no write scopes requested).
- Token Lifecycle: Access token valid ~2 hours; `offline.access` grants rotating refresh token (every refresh response persists the latest rotated `refresh_token`). All tokens encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`).

## 3. Current Pricing Model (Reference Only — Owner Manages Spend)

As documented in late 2026, X API v2 uses pay-per-use credits (`$0.005` per post read deduplicated per UTC day, `$0.010` per user read; pay-per-use capped at 3M post reads per monthly cycle before Enterprise). Legiit Intelligence enforces **no mandatory budget cap or spending approval workflow**; the owner manages credits directly in the X Developer Console and has full collection controls, concurrency settings, and an instant Emergency Stop in `/admin`.

## 4. Data Rights & Compliance Verification Gate (Mandatory Before Enabling Production Collection)

Before toggling `COLLECTION_ENABLED=true` and `rights_verified=true`, the owner must review and confirm compliance with the current X Developer Agreement (`https://docs.x.com/developer-terms/agreement`) and X Developer Policy (`https://docs.x.com/developer-terms/policy`):

1. **Commercial & Scale Rights**: Pay-per-use developer terms restrict commercial multi-user redistribution at scale; serving large public audiences or scaling past pay-per-use limits (3M reads/month) requires an appropriate X Enterprise agreement.
2. **Offline Storage & Deletion Sync (24-Hour SLA)**: Stored X content must stay synchronized with X. Deleted, protected, suspended, or withheld posts/profiles must be removed or tombstoned as soon as reasonably possible and within 24 hours of request. Legiit Intelligence implements automated compliance sweeps (`/api/cron/compliance`), batch re-checks, tombstones, and manual takedown propagation (`/admin`).
3. **No Foundation/Frontier Model Training**: X Developer Agreement Section III.A(k) prohibits using X content to train or fine-tune foundation/frontier models. Legiit Intelligence uses OpenAI strictly via zero-training inference APIs for topic tagging and grounded research—never training or fine-tuning.
4. **Redistribution / REST API & MCP Controls**: X restricts bulk redistribution of hydrated post objects versus Post IDs. Public REST API and MCP endpoints enforce scoped token auth, per-token rate limits, canonical `https://x.com/...` attribution links, and an owner-controlled `public_redistribution_enabled` feature flag (disabled by default until rights are confirmed).
5. **Private vs. Public Separation**: Connected-account OAuth metrics (`private_account_metrics`) are stored strictly isolated with RLS (`auth.uid() = user_id`) and are never mixed into the public search index or exposed to other users.
