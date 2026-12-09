# Implementation and launch gates
1. Inspect provider docs and rights, record endpoints and limits; implement a bounded live smoke test after owner supplies credentials and enables collection. Measure unique usable records, missing metrics, pagination, costs and latency. If rights or credentials are missing, stop production collection and report exact blocker.
2. Scaffold repository, CI, env validation, migrations, RLS and auth. Implement provider adapter, durable jobs, usage ledger, ingestion and deletion. Run unit and integration tests.
3. Implement search, scoring, creator/topic pages, public feed, admin controls, AI research, saved items and growth features. Implement future platform states without fake functionality. Implement OAuth and MCP with actual authorization; report any external approval blocker.
4. Deploy preview to Vercel and dedicated staging Supabase; run browser tests at mobile and desktop widths. Test rate limits, tenant isolation, secret leakage, malicious post text/prompt injection, SQL injection, XSS, duplicate ingestion, retry, cursor pagination, emergency stop and deletion propagation.
5. Production deployment only with owner-authorized services. Apply migrations, configure domain/auth callbacks/cron/email, verify health and actual live ingestion, test sign-up and search using real data. Keep collection disabled until rights verified and owner enables collection. Publish only when launch-critical gates pass.

Acceptance: fresh real X posts visible with correct source URLs; keyword and filter results match database; unknown authors discovered automatically; repeated ingestion does not duplicate posts; scheduled jobs run without browser; metrics and scores reproduce from snapshots; missing values labeled; admin inaccessible to normal users; no private data exposed; future platforms marked In Development; no billing code; no production fixtures; mobile and desktop pass; CI green. Connected-account features must either work with approved OAuth or be explicitly unavailable, never simulated. Deliver production URL, commit, migration list, test evidence, actual spend, known limitations and operations runbook. Do not claim deployment or testing not performed.

# Owner setup
Provide GitHub repo access, Vercel project access, Supabase project access, official X API bearer token, OpenAI key, X developer app OAuth client ID and secret (as applicable), domain and transactional email configuration. Use secure environment settings, never paste secrets into committed files. Owner manages API spending directly; use preview URL until domain chosen.

# References to verify
https://antigravity.google/docs/rules/ ; https://antigravity.google/docs/marketplace/ ; https://supabase.com/docs ; https://vercel.com/docs ; https://docs.x.com/ ; https://viraloutliers.com/docs ; https://viralxoutliers.com/ . Competitor references are functional inspiration, not permission to copy branding or code.


Build all specified X and platform-independent features in one complete build, not a phased release. Other platform integrations alone are deferred. Use English only. No mandatory API budget or spending approval workflow; owner manages provider spending. Read docs/BRAND.md and the attached brand PDF before designing.
