# CostCast

Cloud cost attribution platform that ties infrastructure costs to the code changes that caused them. Uses real billing data to estimate cost impact before code ships.

## Current Phase

Post-discovery, architecting MVP. Customer discovery complete (11+ interviews across State Farm, IBM, Deloitte, Rackspace, AWS, Dell, Nvidia, startups).

## Core Principles

- **Service-level tagging** — not function-level ([ADR-001](docs/decisions/001-service-level-tagging.md))
- **Commit-driven attribution** — every cost change traces to a commit
- **Attribution is the foundation, estimation is the interface** ([ADR-002](docs/decisions/002-attribution-first.md))
- **AWS first** ([ADR-003](docs/decisions/003-aws-first.md))
- **Real billing data, not rate card guesses**

## Docs

| Folder | Contents |
|--------|----------|
| [docs/architecture/](docs/architecture/) | System overview, data model |
| [docs/specs/](docs/specs/) | Dashboard, CI/CD, IDE extension specs |
| [docs/decisions/](docs/decisions/) | Architecture decision records |
| [docs/discovery/](docs/discovery/) | Intelligence brief, open questions |
| [docs/reference/](docs/reference/) | PRD PDF, wireframes |

See also: [roadmap.md](roadmap.md)

## Working Agreement

Early-stage. Decisions get made and reverted — that's exploration. Push back, suggest alternatives, flag tradeoffs. Technical co-founder, not yes-man.
