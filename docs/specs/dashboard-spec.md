# Dashboard Spec

The primary user-facing product. A full-stack web app for cost visibility and attribution.

## Users

| Persona | Frequency | Primary Use |
|---------|-----------|-------------|
| Engineering Manager | Daily | "Which services are driving cost growth? Which commits caused that spike?" |
| DevOps Lead | Weekly | "Are we on budget? Which teams need attention?" |
| Backend Engineer | On-demand | "What's the cost profile of the service I own?" |
| FinOps / Finance | Monthly | "Cost trends by team and service for executive review" |

## Core Views

### Service Cost Overview
- Table/card view of all services with current monthly cost, trend (up/down/flat), and cost baseline
- Sortable by cost, growth rate, team
- Time range selector (7d, 30d, 90d, custom)
- Sparkline per service showing cost trend

### Service Detail
- Time-series chart of cost for a single service
- Breakdown by AWS resource type (Lambda, RDS, S3, etc.)
- Recent commits that touched this service (with estimated delta)
- Annotated cost anomalies linked to commits

### Commit Attribution
- When a cost anomaly is detected (or user clicks a spike on the chart):
  - Show commits merged in the window around the cost change
  - For each commit: author, PR, files changed, estimated cost delta
  - Link to the actual diff

### PR Cost Impact Log
- Chronological list of all PRs that received cost estimates
- Filterable by service, author, team, delta magnitude
- Shows: PR title, services touched, estimated delta, actual delta (when billing data catches up)
- **Estimated vs. actual comparison** — critical for building trust in estimates over time

### Budget Alerts
- Configurable per service or per team
- Threshold types: absolute ($X/month), relative (>Y% increase), anomaly (>Z standard deviations)
- Alert channels: in-dashboard notification, email (Phase 1), Slack (Phase 3)

## Tech Stack

- **Frontend:** Next.js 15 (App Router) + TypeScript, deployed to Vercel
- **Backend:** FastAPI (Python), deployed to Vercel as `experimentalServices` alongside the web app
- **Database:** PostgreSQL on Supabase (`fvhgggxkmcgdvnsereij`, us-east-1); accessed via supabase-py v2 (PostgREST over HTTPS)
- **Auth:** TBD — needs multi-user, team-based access

## Open Questions

- [ ] Multi-tenancy model: separate databases per customer vs. shared with row-level isolation?
- [ ] How much of the dashboard is real-time vs. batch-computed? Cost data from CUR updates a few times daily, not real-time.
- [ ] Should the dashboard show estimated vs. actual delta comparison? (Yes — this builds trust, but requires time lag to validate.)
