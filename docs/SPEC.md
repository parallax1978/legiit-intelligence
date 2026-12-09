# Legiit Intelligence product specification

Customers start with one of three goals: find trends in their industry, decide what to create today, or learn from standout posts. A topic is enough to start. They can add an audience, ask their own question, continue a brief, and reopen a conversation in My research. Research is private to the account or guest browser that created it.

## Research

Grok handles all social research using `x_search` and structured analysis. The engine checks relevant fresh indexed evidence, searches X when necessary, filters candidates for relevance, and refines weak results within a bounded search budget. Accepted public evidence grows the index. Private business context and questions do not seed shared discovery.

The brief answers the customer's question, links claims to original posts, and suggests practical next steps when evidence supports them. Dates and metrics are missing when they cannot be established. Performance figures describe the available sample. An incomplete investigation explains the evidence limit and preserves the posts that were found.

## Background discovery

Vercel schedules discovery and briefing jobs. Postgres persists and leases work and records provider usage. Publication requires relevant, cited evidence. The workspace displays recent grounded briefings with active sources when available.

## Scope

The active research source is X. Supabase handles authentication and account data, including recovery. The Legiit wordmark and Inter typography follow the official brand. The experience remains free. See [release verification](RESEARCH_RELEASE.md) for privacy and deployment gates and the customer usefulness rubric.
