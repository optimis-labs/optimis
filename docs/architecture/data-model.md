# Data Model

How commits, services, and cost changes link together.

## Core Entities

```
┌──────────────┐       ┌──────────────────┐       ┌──────────────┐
│   Commit     │──M:N──│  ServiceChange   │──M:1──│   Service    │
│              │       │                  │       │              │
│ sha          │       │ commit_sha       │       │ id           │
│ author       │       │ service_id       │       │ name         │
│ repo         │       │ files_changed[]  │       │ team         │
│ branch       │       │ change_type      │       │ repo_paths[] │
│ merged_at    │       │ estimated_delta  │       │ aws_tags[]   │
│ pr_number    │       └──────────────────┘       │ cost_baseline│
└──────────────┘                                  └──────┬───────┘
                                                         │
                                                        1:M
                                                         │
                                                  ┌──────▼───────┐
                                                  │  CostRecord  │
                                                  │              │
                                                  │ service_id   │
                                                  │ date         │
                                                  │ amount_usd   │
                                                  │ resource_type│
                                                  │ usage_qty    │
                                                  │ unit_cost    │
                                                  └──────────────┘
```

## Entity Details

### Service
The central organizing concept. A logical grouping of infrastructure owned by a team.

| Field | Type | Description |
|-------|------|-------------|
| id | string | Unique identifier (slug: `auth-service`) |
| name | string | Human-readable name |
| team | string | Owning team |
| repo_paths | string[] | Glob patterns mapping repo files to this service |
| aws_tags | object[] | AWS resource tags that identify this service's infra |
| cost_baseline | float | Rolling 30-day average cost (computed, not stored manually) |
| created_at | timestamp | When the service was registered |

### Commit
A git commit that touched one or more services.

| Field | Type | Description |
|-------|------|-------------|
| sha | string | Git commit SHA |
| author | string | Commit author |
| repo | string | Repository |
| branch | string | Branch name |
| pr_number | int | Associated PR (nullable) |
| merged_at | timestamp | When merged to main (nullable) |
| message | string | Commit message |

### ServiceChange
The junction entity. One record per (commit, service) pair.

| Field | Type | Description |
|-------|------|-------------|
| commit_sha | string | FK to Commit |
| service_id | string | FK to Service |
| files_changed | string[] | Which files in the diff belong to this service |
| change_type | enum | `infra`, `application`, `config`, `mixed` |
| estimated_delta_usd | float | Projected monthly cost impact |
| estimation_method | string | How delta was computed (see below) |
| confidence | enum | `high`, `medium`, `low` |

### CostRecord
Daily cost data per service, sourced from AWS CUR.

| Field | Type | Description |
|-------|------|-------------|
| service_id | string | FK to Service |
| date | date | Billing date |
| amount_usd | float | Total cost for this service on this date |
| resource_type | string | e.g., `EC2`, `RDS`, `Lambda`, `S3` |
| usage_qty | float | Usage units consumed |
| unit_cost | float | Cost per usage unit |

## Key Queries the Model Must Support

1. **"Why did auth-service cost spike last Tuesday?"**
   → CostRecord (find the spike date) → ServiceChange (find commits around that date for that service) → Commit (who, what, why)

2. **"What's the estimated cost impact of this PR?"**
   → Diff analysis → ServiceChange mapping → Service.cost_baseline + CostRecord.unit_cost → estimated_delta

3. **"Which team is driving the most cost growth this quarter?"**
   → CostRecord grouped by service → Service.team → aggregate and rank

4. **"Show me all commits that increased costs by more than $500/month"**
   → ServiceChange where estimated_delta_usd > 500 → join Commit for details

## Estimation Method

When CI/CD computes `estimated_delta_usd`, it uses one of these methods:

| Method | When Used | How It Works |
|--------|-----------|--------------|
| `historical_unit_cost` | Service has 30+ days of billing data | `(current unit cost) × (projected usage change) × (current traffic)` |
| `resource_addition` | New infra resource added (e.g., new RDS instance) | Look up on-demand pricing for the resource type |
| `scaling_projection` | Change affects request volume or compute | `(cost per request from last 30d) × (projected request delta)` |
| `manual_override` | Team sets a known cost for a change | User-provided value |

The `confidence` field reflects data quality:
- **high** — 30+ days of billing history, stable traffic patterns
- **medium** — <30 days history or volatile traffic
- **low** — new service with no billing data, or change type not well understood
