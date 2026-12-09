# Research evidence and operating bounds

Grok is the only social research provider. The Responses API uses native `x_search` for discovery. Grok Chat Completions handles intent, topical relevance, and synthesis.

## Evidence path

- A candidate needs a matching X status ID in xAI response citations. When the citation includes an author, the handle must also match. A neutral status URL verifies the cited ID while leaving the author and post excerpt provider-reported.
- Recent searches use publication time encoded in the cited status ID. Unknown or future dates do not count as fresh evidence. A candidate's fetch time remains separate from its publication date.
- The research engine reuses active, cited database rows within the question's time window. When evidence is thin, a bounded refinement can recheck links from previously collected X posts. Only fresh Grok responses with matching citations and relevant text qualify as sources. New research and discovery ingestion require topical relevance first.
- A full brief requires at least three cited posts from at least two authors and a synthesized finding with supporting sources. Cross-author patterns require links from at least two distinct handles. Opportunities and drafts retain links only to the evidence set. If the evidence is thin or analysis fails, the turn can still show the sources gathered and explain the outcome.
- Citation matching corroborates a post reference. Grok supplies excerpts and metrics from its retrieval, and the application cannot independently prove that each excerpt or number matches the original post. Engagement summaries render the returned snapshots and preserve missing fields. The sample cannot establish platform-wide trends or causation.

## Spend and failure handling

- A turn can start at most three live retrieval calls across the initial and refinement rounds. Live searches get up to 26 seconds, and a refinement needs at least 22 seconds of remaining retrieval time. A timed-out or unreadable intent plan falls back to direct topic extraction. Administrator or cron authorization is required to force live search or set a diagnostic query.
- Ordinary interactive retrieval and discovery workers claim a query in Postgres before requesting Grok. A successful call sets the configured cooldown. A failed or interrupted attempt leaves a short claim expiry. This prevents simultaneously paying for the same ordinary normalized search while allowing retries.
- Public and signed-in research quotas require a working shared database. Quotas count requests rather than dollars. Provider result counts guide search depth, but xAI charges for the provider's actual retrieval effort. A provider billing cap and invoice reconciliation remain separate controls.
- Search failures are recorded with status, latency, and a distinct operation. Their costs remain unknown until reconciled with provider billing. A partial or exhausted search cannot generate a confident-looking empty report or replace a public briefing.

## Release validation

Run the unit and integration suite, then exercise the research workspace against a staging deployment with test accounts and approved Grok credits. Verify at least one ordinary query, a recent narrow-window query, a follow-up grounded in prior findings, a case with missing metrics, and a query expected to yield sparse evidence. Compare each substantive finding with the cited source and record which answers would change a publishing decision. Reconcile provider cost and check that concurrent duplicate requests do not create duplicate retrieval.

Batch refresh can surface confirmed, cited results for the requested IDs. Missing or model-only unavailable IDs do not establish that a post was removed. Any confirmed removal should follow the application's tombstone process rather than inferring deletion from retrieval failure.

When an owner reopens a saved conversation, the server checks the retained source IDs against current deletion states. It withholds the affected answer and every later answer in the conversation, since follow-ups can quote earlier findings. A source missing from the index can still be valid evidence for a saved report. If the database check itself fails, the server withholds the history until it can complete that check.
