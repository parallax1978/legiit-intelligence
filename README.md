# Legiit Intelligence

Legiit Intelligence helps creators, marketers, and business owners find trends in their industry, decide what to create next, and learn from standout posts on X. Each research brief includes links to original posts and explains where the available evidence is limited.

Start on the [production site](https://legiit-intelligence.vercel.app/). Choose a goal and give it an industry or topic. Add an audience if it helps. Continue the conversation in the brief or reopen it from My research. Research and business context stay private.

## Development

The application uses Next.js on Vercel, Supabase Postgres and Auth, and xAI Grok with native `x_search`. Background jobs find new public sources and publish evidence-backed briefings. The customer experience is free.

Use Node 22 and pnpm 10. From the checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Run `pnpm verify:all` for typecheck, lint, unit and integration tests, and the production build. Run `pnpm test:e2e` for the desktop and mobile browser suite after installing Chromium through Playwright or setting `PLAYWRIGHT_CHROME_PATH` to a compatible browser.

- [Product specification](docs/SPEC.md)
- [Release verification and database rollout](docs/RESEARCH_RELEASE.md)
- [Evidence and cost controls](docs/RESEARCH_EVIDENCE.md)
- [Operations and authentication](docs/RUNBOOK.md)
