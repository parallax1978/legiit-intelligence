# Research workspace rollout

The main journey offers three starting points: find trends, get content ideas, and study standout posts. An optional audience shapes the answer. Customers can follow up on a brief or reopen it under My research. Account research belongs to the signed-in account. Guest research is accessible while signed out in the same browser for the lifetime of its 30-day cookie.

The original Legiit wordmark and Inter type are used throughout. Inter is bundled from the pinned `@fontsource/inter@5.2.8` package under the included SIL Open Font License so builds work without contacting a font CDN.

## Rollout

1. Verify the Supabase project and applied migrations `0001`–`0008`. Confirm current role grants and create a recovery point using the team's normal database backup process.
2. Coordinate the application and database changes in one release window. Apply `0009_private_research_sessions.sql` as one transaction and record it in migration history. This changes visibility and preserves historical rows. Existing guest reports without proof of ownership will no longer open. The migration also changes future account deletions to cascade through research.
3. Verify that every research session is private and that only the server role can execute `save_research_turn` and the privileged operational functions. Deploy the tested revision after the migration commits. The previous application uses privileged database reads and must not serve research requests once the rollout is complete.
4. Check production health and use authorized test accounts and a separate guest browser to verify history isolation, follow-ups, password recovery, and source removal. Confirm email delivery through the approved inbox and Supabase SMTP configuration.
5. If an application rollback is necessary, retain the privacy migration. Pause research traffic if rollback would reintroduce the old privileged paths, then roll forward with a fix.

## Verify usefulness with live evidence

Sample one relevant industry for each of the three starting points. Review the actual sources and score whether the brief answers the question, makes source limitations clear, and gives the reader a concrete next step. Verify timestamps and performance figures against the available original posts. Repeat one narrow query with insufficient evidence and one follow-up. Record completed useful briefs, time to answer, failed attempts, and actual xAI usage. Compare repeat and fresh runs before adjusting search depth or background cadence.

Use a staging project or an approved production test account and cost allowance for these runs. The local browser tests exercise the customer journey with controlled responses and the database migration was verified on disposable PostgreSQL. [Research evidence and operating bounds](RESEARCH_EVIDENCE.md)
