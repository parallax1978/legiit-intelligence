# xAI Grok API (`api.x.ai`) Empirical Capability Report

Verified live against `https://api.x.ai/v1/responses` and `https://api.x.ai/v1/chat/completions` on `2026-12-09` using model `grok-4.20-0309-non-reasoning`.

## 1. Verified `x_search` Tool Capabilities (Responses API)

| Capability | Sub-Tool Invoked by Grok | Empirical Verification Result | Cost Model (xAI Docs) | Verified Fields Returned | Fields Genuinely Unavailable (`NULL`) |
| --- | --- | --- | --- | --- | --- |
| Topic & Keyword Post Discovery | `x_keyword_search` / `x_semantic_search` | Returned 6 real verbatim English X posts with `url_citation` annotations, exact numeric status IDs, canonical `x.com` URLs, ISO timestamps, display names, bios, and live engagement metrics (`$0.062` / call) | `$5 / 1k posts fetched` + tokens | `external_id`, `url`, `author_username`, `author_display_name`, `author_bio`, `text`, `published_at`, `impressions`, `likes`, `replies`, `reposts`, `quotes`, `bookmarks` | `author_followers_count` (often null in post search; enriched via `x_user_search`) |
| Creator Profile Lookup | `x_user_search` (requires `tool_choice: "required"`, no `allowed_x_handles` filter) | Verified live on `@levelsio`: `x_users_fetched: 3`, exact live `followers_count: 999102`, live bio, `verified_type: "Blue Verified"` (`$0.035` / call) | `$10 / 1k profiles fetched` + tokens | `username`, `display_name`, `bio`, `followers_count`, `verified_type` | `following_count`, `post_count`, `listed_count`, `account_created_at` |
| Creator Recent Timeline | `x_search` with `allowed_x_handles: [handle]` (supports up to 20 handles) | Verified live on `@levelsio`: `x_posts_fetched: 6`, **6/6 posts matched citation annotations**, live timestamps & metrics (`$0.041` / call) | `$5 / 1k posts fetched` + tokens | Verbatim posts + `impressions`, `likes`, `replies`, `reposts`, `quotes`, `bookmarks` | Private click metrics |
| Post Metric Refresh & Compliance | `x_thread_fetch` | Verified live on status `2130239484029816883`: observed real incrementing metrics 3 minutes later (`impressions: 14569 -> 14607`, `likes: 159 -> 160`, `bookmarks: 355 -> 356`, `$0.027` / call) | `$5 / 1k posts fetched` + tokens | Live refreshed metrics enabling real multi-snapshot Velocity (`Δ/hr`) & Acceleration (`Δ²/hr²`) | Non-public click metrics |

## 2. Critical Anti-Hallucination Safeguards Engineered from Empirical Testing

1. **Always enforce `tool_choice: "required"`** on all `x_search` requests. Without it, profile lookups can answer from stale pretraining memory (`x_users_fetched: 0`).
2. **Always enforce strict Structured Outputs** (`text.format = { type: "json_schema", strict: true, schema }`). Without it, `x_search` returns narrative Markdown instead of machine-parseable JSON.
3. **Always verify `usage.server_side_tool_usage_details`**:
   - Post methods reject output if `x_posts_fetched === 0`.
   - Profile lookups reject output if `x_users_fetched === 0`.
4. **Always cross-check post IDs against `url_citation` annotations** returned by `x_search` so ungrounded status IDs are never persisted.
5. **Exact spend tracking**: Recorded from `usage.cost_in_usd_ticks / 1e10` directly into `provider_usage`.

## 3. Verified AI Analysis Capabilities (`api.x.ai/v1/chat/completions`)

- Natural-language search filter translation (read-only Zod-validated JSON).
- Grounded research synthesis with explicit `<untrusted_post>` prompt-injection isolation and real post citations.
- Batch topic classification mapped strictly against the 100-topic taxonomy allowlist.
- Qualitative Creator Content Assessment (explicitly labeled `AI Assessment (Grok)` and strictly separated from verified numerical metrics).
