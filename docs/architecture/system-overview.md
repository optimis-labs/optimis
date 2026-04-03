# System Overview

CostCast has three components and a shared data layer. The dashboard is the primary product surface. The CI/CD integration is the core engine. The IDE extension is deferred.

```
┌─────────────────────────────────────────────────────────────┐
│                        DASHBOARD                            │
│  Cost-by-service views, commit-linked deltas, trend         │
│  analytics, budget alerts, drill-down to PR/commit          │
└──────────────────────────┬──────────────────────────────────┘
                           │ reads from
┌──────────────────────────▼──────────────────────────────────┐
│                      DATA LAYER                             │
│                                                             │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │  Service     │  │  Cost        │  │  Commit           │  │
│  │  Registry    │  │  Records     │  │  Analysis         │  │
│  │              │  │  (from CUR)  │  │  Results          │  │
│  └─────────────┘  └──────────────┘  └───────────────────┘  │
│                                                             │
└────────┬────────────────────┬───────────────────┬───────────┘
         │                    │                   │
         │ writes to          │ writes to         │ writes to
┌────────▼─────────┐  ┌──────▼────────┐  ┌──────▼──────────┐
│  SERVICE         │  │  COST         │  │  CI/CD          │
│  REGISTRY        │  │  INGESTION    │  │  INTEGRATION    │
│  CONFIG          │  │  PIPELINE     │  │                 │
│                  │  │               │  │  Analyzes PRs,  │
│  Maps repos/     │  │  AWS CUR →    │  │  maps diffs to  │
│  directories     │  │  S3 → query   │  │  services,      │
│  to services     │  │  layer        │  │  estimates cost  │
│                  │  │               │  │  delta           │
└──────────────────┘  └───────────────┘  └─────────────────┘
```

## Component Details

### 1. Dashboard (Full-Stack Web App)

The primary user-facing product. What users interact with daily.

**Core views:**
- **Service cost breakdown** — current spend per service, trend over time
- **Commit attribution** — when costs spike, trace to the exact commits that caused it
- **PR cost impact history** — log of all cost deltas surfaced during CI/CD
- **Budget alerts** — configurable thresholds per service or team
- **Drill-down** — from a cost anomaly → service → commit → diff

**Users:** Engineering managers (daily), DevOps leads (weekly), FinOps (monthly reviews)

**Tech stack:** TBD. Likely Next.js or similar. The dashboard is a standard full-stack app — the interesting engineering is in the data layer and CI/CD integration.

### 2. CI/CD Integration (The Engine)

This is the least defined and most important piece. It does two things:

**A. Commit Analysis (Attribution)**
On every PR or merge to main:
1. Parse the diff
2. Determine which services were touched (using service registry mappings)
3. Look up historical cost data for those services
4. Compute estimated cost delta: `(unit cost from last 30d billing) × (projected volume from current traffic)`
5. Post a PR comment with the cost impact summary
6. Optionally block merge if delta exceeds threshold

**B. Cost Regression Gate**
Configurable threshold (e.g., "block PRs that increase service cost by >10%"). Runs as a CI check — pass/fail with human-readable explanation.

**Deployment model options (OPEN — needs decision):**

| Option | Pros | Cons |
|--------|------|------|
| GitHub Action | Easy adoption, runs in user's CI | Limited compute, cold starts, secrets management |
| Standalone agent (webhook) | Full control, persistent state, can do heavier analysis | More infra for us to run, more onboarding friction |
| Hybrid: lightweight GH Action that calls our API | Best of both — minimal user-side config, heavy lifting on our backend | Requires hosted backend from day 1 |

See [CI/CD Integration Spec](../specs/cicd-spec.md) for detailed requirements.

### 3. IDE Extension (Parked — Not Cut)

Pre-deployment cost visibility in the editor. Before pushing, an engineer sees: "This change to auth-service will add ~$140/month based on current traffic."

**Why it's parked:**
- Requires the attribution layer to be working first (needs historical cost data)
- CI/CD integration delivers similar value at a later point in the workflow
- IDE extensions have high maintenance cost across editors
- Can revisit once CI/CD integration proves the estimation model works

**Why it's not cut:**
- Highest-frequency touchpoint (every save vs. every PR)
- Customer interviews surfaced desire for "shift-left" cost visibility
- Architecturally, if the estimation API exists for CI/CD, an IDE extension is just a different client

### 4. Cost Ingestion Pipeline

Pulls real billing data from AWS and maps it to services.

**Data source:** AWS Cost and Usage Reports (CUR) exported to S3
- More granular than Cost Explorer API
- Includes resource-level line items with tags
- Updated multiple times daily

**Pipeline:**
1. CUR lands in customer's S3 bucket (or ours, depending on deployment model)
2. Query via Athena or ingest into our own data store
3. Map resource tags → service registry entries
4. Compute per-service cost aggregates (daily, weekly, monthly)
5. Store time-series for trend analytics and estimation baseline

**The critical join:** AWS resource tags must match service registry entries. Onboarding must make this mapping easy — either auto-detect from existing tags or provide a simple UI to map tags to services.

### 5. Service Registry

The mapping layer that connects everything.

```
Service: "auth-service"
  ├── Repo paths: ["backend/services/auth/**", "infra/modules/auth/**"]
  ├── AWS resource tags: [{"service": "auth"}, {"team": "identity"}]
  ├── Team owner: "Identity Team"
  └── Cost baseline: $2,340/month (computed from CUR)
```

**How it's populated:**
- Initial setup: user maps their services via onboarding wizard
- Ongoing: auto-detect new services from tag patterns or repo structure changes
- Override: manual edits via dashboard

This is the linchpin. If the service registry is wrong, attribution is wrong and estimates are wrong. Onboarding UX for this is critical.
