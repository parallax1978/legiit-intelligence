# Legiit Intelligence — xAI Grok Cost & Efficiency Audit

**Audit Date**: December 9, 2026  
**Data Sources**: Live Supabase production database (`tlqrfqqusbgoyclvpczg`, `public.provider_usage`, `public.posts`, `public.post_metrics`, `public.profiles`, `public.discovery_queries`, `public.jobs`), Vercel cron logs, and official xAI pricing (`https://docs.x.ai/developers/pricing`).

---

## 1. Official xAI Pricing Baseline (`docs.x.ai/developers/pricing`)

| Component | Rate (USD) | Notes |
|---|---|---|
| `grok-4.20-0309-non-reasoning` (Active Default) | **$1.25 / 1M input**, **$0.20 / 1M cached** (-84%), **$2.50 / 1M output** | Cheapest current Grok 4.20/4.3 tier; zero reasoning-token overhead |
| `grok-4.20-0309-reasoning` / `grok-4.3` | **$1.25 / 1M input**, **$0.20 / 1M cached**, **$2.50 / 1M output** | Same rate per token, but reasoning models burn hidden reasoning tokens billed at output rate |
| `grok-4.5` / `grok-4.6` / `grok-4.7` | **$2.00 / 1M input**, **$0.30–$0.50 / 1M cached**, **$6.00 / 1M output** | +60% input, +140% output vs `grok-4.20-0309-non-reasoning` |
| Native `x_search` Tool — Posts Fetched | **$5.00 / 1,000 X posts fetched** (`$0.005 / post`) | Billed per post fetched inside `x_search` (including parent/quoted posts), **not deduplicated across calls** |
| Native `x_search` Tool — Profiles Fetched | **$10.00 / 1,000 X profiles fetched** (`$0.010 / profile`) | Billed per user profile fetched via `x_user_search` |
| Batch API (async offline jobs) | **20% discount** across token types | Applicable to future bulk offline classification/synthesis |

---

## 2. Actual Historical Expenditure (Pre-Optimization)

- **Logged Production/Staging API Requests (`public.provider_usage`)**: **60 HTTP 200 calls** totaling **$4.419380 actual provider-reported USD** (from `usage.cost_in_usd_ticks / 1e10`).
- **Unlogged Local VM CLI Probes** (`smoke:x` + empirical xAI tool verification): **~8 calls (~$0.48)**, plus **~12–15 unlogged chat completions (~$0.04)** dropped by a pre-`9c5b6b6` unawaited `void db.from("provider_usage").insert(...)` bug.
- **Total Spend to Date**: **~$4.94 across ~68 live calls**, which exhausted the initial ~$5 xAI credit balance.

### Breakdown by API Operation (Exact Logged DB Numbers)

| Operation | Endpoint | Calls | Actual Cost (USD) | Share | Avg / Call | Avg Latency | Returned |
|---|---|---:|---:|---:|---:|---:|---:|
| `xai_search_posts` | `/v1/responses#x_search` | 41 | **$3.732555** | **84.46%** | $0.0910 | 15,279ms | 251 |
| `xai_user_timeline` | `/v1/responses#x_search` | 7 | **$0.435158** | **9.85%** | $0.0622 | 12,951ms | 57 |
| `xai_lookup_profile` | `/v1/responses#x_user_search` | 7 | **$0.235654** | **5.33%** | $0.0337 | 1,708ms | 7 |
| `intelligence_semantic_relevance_gate` | `/v1/chat/completions` | 3 | **$0.012467** | **0.28%** | $0.0042 | 2,140ms | 3 |
| `intelligence_plan_intent` | `/v1/chat/completions` | 2 | **$0.003546** | **0.08%** | $0.0018 | 1,450ms | 2 |
| **Total Logged** | | **60** | **$4.419380** | **100%** | **$0.0737** | — | **320** |

**Key Economic Reality**: **99.64% ($4.4034)** of logged spend was `/v1/responses` (`x_search` tool calls + search orchestration tokens). Pure LLM analysis (`/v1/chat/completions`) accounted for only **0.36% ($0.0160)**.

### Development Testing vs. Production Research Breakdown

| Bucket | Calls | Actual Cost (USD) | Share | Outcome |
|---|---:|---:|---:|---|
| Early pre-JSON-schema parser bug (`08:21–08:35 UTC`) | 10 | **$1.025857** | 23.2% | 0 posts saved (pure dev bug waste, fixed) |
| Intelligence engine 60s-timeout tests (`09:03–09:13 UTC`) | 26 | **$1.544001** | 34.9% | Persisted ~121 posts + creators, but timed out before saving reports (fixed) |
| Autonomous background cron worker (`*/5` & `*/15` auto-runs) | 22 | **$1.753136** | 39.7% | 173 fetched / 164 unique ingested across `discovery_search` & `author_timeline` |
| On-demand Profile Grader (`@levelsio`) | 2 | **$0.096386** | 2.2% | 1 profile + 10 timeline posts persisted |
| Unlogged local CLI smoke/probe tests | ~8 | **~$0.48** | — | Empirical schema & tool-grounding verification |

### Unit Economics of the Existing 285 Posts & 210 Creators

- **All-in logged spend**: `$4.4194 / 285` = **$0.0155 / unique post** (`$0.0210 / unique creator`).
- **Productive spend only** (excluding 14 zero-result calls totaling `$1.1986` / 27.1% waste): `$3.2208 / 285` = **$0.0113 / unique post** (`$0.0153 / unique creator`).
- **Duplicates observed**: `299` `post_metrics` snapshots across `285` unique posts = **14 duplicate post observations (4.68% duplicate rate)**; `discovery_queries` recorded `4` duplicates out of `120` fetched (**3.33%**).

---

## 3. Architectural Optimizations Implemented (Migration `0008` + Engine & Scheduler Refactor)

1. **Full Provider-Reported vs. Estimated Telemetry (`0008_cost_intelligence_and_caching.sql`, `xai-grok/client.ts`, `grok-json.ts`, `ai/client.ts`)**:
   - Captures exact `input_tokens`, `cached_tokens`, `output_tokens`, `reasoning_tokens`, `x_search_calls`, `x_posts_fetched`, `x_users_fetched`, `actual_cost_usd` (`cost_in_usd_ticks / 1e10`), `cost_source` (`provider_reported | estimated | cached`), `cache_hit`, `duplicate_records_skipped`, `user_id`, `session_id`, and `agent_type`.
2. **Shared Semantic Research Cache (`research_semantic_cache`)**:
   - Canonicalizes prompts + business context hash; serves exact/equivalent fresh queries in ~50ms at **$0.00 API cost** (6h TTL for trending/viral/controversial, 24h for evergreen), cloning into isolated user sessions for independent follow-ups.
3. **Database-First Sufficiency Gate + Zero-AI Pre-Filter (`cache-utils.ts`, `engine.ts`)**:
   - Deterministically drops stubs (<25 chars), pure-link/giveaway/airdrop spam, and copy-pasted bot duplicates at `$0.00` before LLM scoring.
   - If Supabase already holds `>= 6` fresh candidates yielding `>= 5` semantically relevant posts across `>= 4` distinct authors, skips live `x_search` completely (**$0.00 tool spend**; total turn cost **~$0.014**!).
4. **Query Deduplication Ledger (`query_dedupe_ledger`) + Adaptive 1-Query-First Depth**:
   - Replaced mandatory 2-parallel-`x_search` calls (`~$0.18`) and `maxTurns: 2` (`~$0.12/call`) with single-turn (`maxTurns: 1`, `~$0.065`) 1-query-first execution + cooldown ledger + early stopping once `>= 5` verified sources pass relevance gating (only invoking Round 2 refinement when evidence is genuinely thin/noisy).
5. **Cached Intent Plans + Compact Rolling 3-Turn Context**:
   - Caches fresh intent plans in `ai_classification_cache` and trims multi-turn conversation history to a compact rolling 3-turn window instead of resending 10 full turns.
6. **Eliminated Runaway Background Cron Burn (`vercel.json`, `worker.ts`, `scheduler.ts`, `agents.ts`)**:
   - Removed automatic spawning of 3 unrequested `author_timeline` jobs per `discovery_search` (saving **~$0.29 per discovery batch**) and cancelled 24 queued backlog jobs.
   - Right-sized cron schedules: `/api/cron/agents` every 6h (freshness guard 5.5h), `/api/cron/discover` every 6h (max 2 demand-prioritized queries), `/api/cron/worker` every 30m, `/api/cron/compliance` daily, `/api/cron/alerts` daily.
   - Reduced steady-state autonomous background burn from **~$35–$57/day ($1,050–$1,700/mo)** to **~$0.85–$1.20/day (~$26–$36/mo)** — a **~97% reduction** while keeping homepage intelligence fresh and demand-driven!
7. **Administrative Cost Intelligence Dashboard (`/admin`, `/api/admin/cost-intelligence`)**:
   - Full live visibility into total spend (Provider-Reported vs. Estimated), daily/weekly/monthly spend, projected monthly spend, cost per user/session/agent/post/creator, cost by model & operation, cache hit rate, and duplicate retrieval rate — with zero arbitrary spending blocks.
8. **Owner-Configurable Research Quality & Spend Controls (`/admin`, `src/lib/config/intelligence-policy.ts`)**:
   - All four levers (**Background Research Frequency**, **Research Depth**, **Source Requirements & Reuse**, and **Collection Volume & Database Growth**) are directly editable in `/admin` with one-click presets (*Balanced Efficiency*, *Deep Intelligence*, *Aggressive Database Growth*), stored in `system_settings.intelligence_policy`, and enforced live without code redeploys. Hourly cron triggers skip at `$0.00` API cost when inside the owner's configured interval.
