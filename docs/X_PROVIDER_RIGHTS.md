# xAI Grok API Data-Use Rights & Compliance Record

**Active Provider**: First-party xAI Grok API (`https://api.x.ai/v1/responses` with native `x_search`, plus `https://api.x.ai/v1/chat/completions`)  
**Official X API (`api.x.com`) Status**: Permanently removed from architecture per owner directive.

## Compliance & Data Integrity Commitments
1. **Public English Content Only**: Legiit Intelligence collects only public English X posts and public creator metadata returned live by xAI Grok's native `x_search` tool. Protected accounts and private direct messages are never collected.
2. **Live Grounding Required**: Every `x_search` call enforces `tool_choice: "required"`, strict JSON Schema structured outputs, `x_posts_fetched`/`x_users_fetched` verification, and `url_citation` ID cross-checking. Model memory answers are rejected.
3. **Zero Fabricated Metrics**: Unobserved numeric fields (e.g., `following_count`, `post_count`, or private link/profile clicks) remain `NULL` in Postgres and render as `Unavailable` in the UI.
4. **Clear Separation of Metrics vs. AI**: Deterministic outlier/velocity/grade calculations run strictly on verified snapshots; qualitative Grok AI insights are always explicitly badged as `AI Assessment (Grok)`.
5. **24-Hour Deletion & Tombstone Propagation**: Deleted, protected, or takedown-requested posts and profiles are tombstoned via Postgres RPCs (`propagate_post_tombstone`, `propagate_profile_tombstone`) and redacted from search, bookmarks, and API responses within 24 hours.
6. **Canonical Attribution**: Every displayed post and creator links directly to canonical `https://x.com/...` URLs.
7. **Owner Controls**: Owner activates/pauses collection, verifies rights, triggers emergency stop, and manages xAI account credits directly at [console.x.ai](https://console.x.ai).
