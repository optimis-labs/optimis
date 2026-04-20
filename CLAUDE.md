# Optimis

Cloud cost attribution platform that ties infrastructure costs to the code changes that caused them. Uses real billing data to estimate cost impact before code ships.

## Current Phase

Post-discovery. MVP shell (auth + dashboard on seed data) live at `optimis-labs.vercel.app/dashboard`. Next focus: **attribution engine + real AWS CUR ingestion** — see [docs/plans/attribution-engine.md](docs/plans/attribution-engine.md) for the authoritative build plan.

## Core Principles

- **Service-level tagging** — not function-level ([ADR-001](docs/decisions/001-service-level-tagging.md))
- **Commit-driven attribution** — every cost change traces to a commit
- **Attribution is the foundation, estimation is the interface** ([ADR-002](docs/decisions/002-attribution-first.md))
- **AWS first** ([ADR-003](docs/decisions/003-aws-first.md))
- **Real billing data, not rate card guesses**
- **Every attribution row carries `method` + `confidence`** — never show a number without them. No existing tool does this; it's the moat.

## Attribution mental model (read before touching the engine)

Cost lives at the resource level. "Commit X caused $Y" is only well-defined in specific cases. Every cost delta falls into one of three buckets:

- **Bucket A — Infra creation/modification.** IaC diff → tag resource with `optimis:commit_sha` on apply → CUR rows carry commit provenance directly. Confidence: HIGH.
- **Bucket B — Usage/efficiency drift on existing resources.** Tag containerized workloads with commit SHA at deploy + enable AWS Split Cost Allocation Data → per-task hourly cost by commit. Multiple commits same hour → surface all as plausible, do not force a split. Confidence: MEDIUM–HIGH.
- **Bucket C — Organic.** No deploy in window. Traffic growth, pricing, console changes. Not a commit's fault. Attribute to "Baseline growth" bucket. Confidence: N/A.

Full logic and the attribution algorithm pseudocode live in [docs/plans/attribution-engine.md §4.4](docs/plans/attribution-engine.md).

## Docs

| Folder | Contents |
|--------|----------|
| [docs/plans/](docs/plans/) | **Build plans — start here.** Attribution engine, MVP demo. |
| [docs/architecture/](docs/architecture/) | System overview, data model |
| [docs/specs/](docs/specs/) | Dashboard, CI/CD, IDE extension specs |
| [docs/decisions/](docs/decisions/) | Architecture decision records |
| [docs/discovery/](docs/discovery/) | Intelligence brief, open questions |
| [docs/reference/](docs/reference/) | PRD PDF, wireframes |

See also: [roadmap.md](roadmap.md)

## Working Agreement

Early-stage. Decisions get made and reverted — that's exploration. Push back, suggest alternatives, flag tradeoffs. Technical co-founder, not yes-man.
