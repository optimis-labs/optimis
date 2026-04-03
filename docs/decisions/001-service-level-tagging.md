# ADR-001: Service-Level Tagging

**Status:** Accepted
**Date:** 2026-03

## Context

Cost attribution requires mapping infrastructure to code ownership. Three granularity levels were considered:

- **Function-level** — tag individual functions, API endpoints, DB queries
- **Resource-level** — tag individual AWS resources (each Lambda, each RDS instance)
- **Service-level** — tag logical groupings of infrastructure owned by a team

## Decision

Service-level tagging. A "service" is a logical grouping of infrastructure a team owns (e.g., "auth-service", "payment-processing", "media-pipeline").

## Rationale

- **Function-level is an adoption killer.** It requires deep instrumentation, makes onboarding expensive, and creates maintenance overhead that engineering teams won't sustain. This was explicitly validated in customer interviews — teams already struggle to maintain basic resource tagging.
- **Resource-level is too granular for attribution.** When a cost spike happens, teams don't think "which Lambda caused this?" — they think "which service?" The unit of accountability in organizations is the team/service, not the resource.
- **Service-level maps to how teams already work.** Most orgs already have some notion of service ownership. We align with it rather than imposing a new taxonomy.

## Tradeoffs

- We sacrifice granularity within a service. If auth-service costs spike, we can tell you it was auth-service and which commits touched it, but not which specific Lambda within auth-service drove the cost.
- This is acceptable for MVP. Per-resource drill-down within a service can be added later without changing the core model.
