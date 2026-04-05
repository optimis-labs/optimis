# CostCast MVP — 2-Day Build Plan

## Context

Building a working demo of CostCast — a cloud cost attribution platform. Two surfaces: (1) dashboard showing cost-by-service with commit attribution, and (2) GitHub Action that estimates cost impact on PRs. All development uses seed data (no real AWS account). Claude is building this in ~2 days.

**Architecture:** FastAPI backend (the platform) + Next.js frontend (a client) + GitHub Action (a client). The API is the single source of truth.

```
Dashboard (Next.js/Vercel) ──▶ CostCast API (FastAPI/Vercel) ◀── GitHub Action (in CI)
                                        │
                                   PostgreSQL (Supabase)
```

**Security model:** Customer code never leaves their CI. The GitHub Action sends only file paths + change classifications to the API. No source code.

---

## Tech Stack

| Layer | Choice |
|-------|--------|
| Backend API | FastAPI, supabase-py v2, Alembic (migrations only), Pydantic v2, Python 3.12 |
| Database | PostgreSQL on Supabase (`fvhgggxkmcgdvnsereij`, us-east-1) |
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind, shadcn/ui, Recharts |
| GitHub Action | TypeScript, Node20, @actions/core, @actions/github |
| API deploy | Vercel (experimentalServices, alongside web) |
| Frontend deploy | Vercel |
| Python tooling | uv + pyproject.toml |

---

## Repo Structure

```
yc-2026/
├── api/                              # FastAPI backend
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                   # FastAPI app, CORS, lifespan
│   │   ├── config.py                 # Settings (SUPABASE_URL, SUPABASE_SERVICE_KEY, etc.)
│   │   ├── database.py               # supabase-py client (PostgREST over HTTPS)
│   │   ├── models/                   # SQLAlchemy models (used by Alembic migrations only)
│   │   ├── schemas/                  # Pydantic request/response schemas
│   │   ├── routes/                   # API endpoints
│   │   └── services/                 # Business logic
│   ├── alembic/                      # Migrations (run locally via DATABASE_URL_DIRECT)
│   ├── seed/                         # Seed data (Acme Corp demo)
│   ├── tests/
│   ├── pyproject.toml
│   └── Dockerfile
├── web/                              # Next.js dashboard
│   ├── src/
│   │   ├── app/dashboard/            # Pages
│   │   ├── lib/api.ts                # Typed API client
│   │   └── components/               # Charts, tables, UI
│   ├── package.json
│   └── next.config.ts
├── action/                           # GitHub Action
│   ├── action.yml
│   ├── src/                          # Diff parser, classifier, API client
│   └── package.json
└── docs/                             # Existing docs
```

---

## Database Schema

### `services`
| Column | Type | Notes |
|--------|------|-------|
| id | TEXT PK | slug: "auth-service" |
| name | TEXT | human-readable |
| team | TEXT | owning team |
| repo_paths | JSONB | glob patterns |
| aws_tags | JSONB | resource tag matchers |
| cost_baseline | NUMERIC(12,2) | rolling 30d avg (computed) |
| created_at | TIMESTAMPTZ | |

### `cost_records`
| Column | Type | Notes |
|--------|------|-------|
| id | SERIAL PK | |
| service_id | TEXT FK→services | |
| date | DATE | |
| amount_usd | NUMERIC(12,4) | |
| resource_type | TEXT | EC2, RDS, Lambda, S3 |
| usage_qty | NUMERIC(16,4) | |
| unit_cost | NUMERIC(12,6) | |
| UNIQUE | (service_id, date, resource_type) | |

### `commits`
| Column | Type | Notes |
|--------|------|-------|
| sha | TEXT PK | |
| author | TEXT | |
| repo | TEXT | |
| branch | TEXT | |
| pr_number | INTEGER | nullable |
| merged_at | TIMESTAMPTZ | |
| message | TEXT | |

### `service_changes`
| Column | Type | Notes |
|--------|------|-------|
| id | SERIAL PK | |
| commit_sha | TEXT FK→commits | |
| service_id | TEXT FK→services | |
| files_changed | JSONB | |
| change_type | TEXT | infra/application/config/mixed |
| estimated_delta_usd | NUMERIC(12,2) | |
| estimation_method | TEXT | |
| confidence | TEXT | high/medium/low |
| created_at | TIMESTAMPTZ | |
| UNIQUE | (commit_sha, service_id) | |

### `pr_estimates`
| Column | Type | Notes |
|--------|------|-------|
| id | SERIAL PK | |
| repo | TEXT | |
| pr_number | INTEGER | |
| total_delta_usd | NUMERIC(12,2) | |
| gate_status | TEXT | pass/fail/override |
| comment_posted | BOOLEAN | |
| estimated_at | TIMESTAMPTZ | |
| actual_delta_usd | NUMERIC(12,2) | filled later |
| UNIQUE | (repo, pr_number) | |

---

## API Endpoints

All prefixed `/v1` in the FastAPI app. Vercel strips the `/api` routePrefix before forwarding, so the public URL is `https://yc-2026-three.vercel.app/api/v1` → routes to FastAPI at `/v1`.

| Method | Path | Purpose |
|--------|------|---------|
| GET | /services | List services |
| POST | /services | Create service |
| GET | /services/{id} | Service detail |
| PUT | /services/{id} | Update service |
| DELETE | /services/{id} | Delete service |
| GET | /costs?range=30d | Per-service cost overview (aggregates + sparkline data) |
| GET | /costs/{service_id}?range=30d | Service time series + resource breakdown |
| GET | /commits?service_id=X&from=D&to=D | Commits for a service in time window |
| POST | /estimate | Receive metadata from GH Action → return estimates |
| POST | /ingest | Accept CUR data, upsert cost records |
| GET | /estimates?repo=X | List PR estimate results |

---

## Build Order (2 days)

### Day 1: API + Database + Seed Data + Dashboard

**Block 1: Project scaffold**
- [ ] Initialize FastAPI project in `api/` with pyproject.toml
- [ ] Initialize Next.js project in `web/` with Tailwind + shadcn/ui
- [ ] Set up Supabase project, configure SUPABASE_URL + SUPABASE_SERVICE_KEY
- [ ] SQLAlchemy models for all 5 tables (used only for Alembic migrations)
- [ ] Alembic init + first migration (run locally via DATABASE_URL_DIRECT)
- [ ] `.env.example` for both api/ and web/

**Block 2: Seed data**
- [ ] Acme Corp demo: 4 services, 90 days cost records, ~50 commits, service_changes
- [ ] Seed script that populates everything
- [ ] Verify: `alembic upgrade head` (local, via DATABASE_URL_DIRECT) && `python -m seed.seed` works

**Block 3: Core API routes**
- [ ] Services CRUD
- [ ] Costs endpoints (overview + service detail)
- [ ] Commits endpoint
- [ ] FastAPI auto-docs at /docs

**Block 4: Dashboard pages**
- [ ] Layout with sidebar nav
- [ ] `lib/api.ts` — typed fetch client for all API endpoints
- [ ] Service Cost Overview (`/dashboard`) — table with sparklines, trends
- [ ] Service Detail (`/dashboard/services/[id]`) — time series chart, resource breakdown, commits
- [ ] Commit Attribution (`/dashboard/commits`) — filterable table
- [ ] Settings (`/dashboard/settings`) — service registry CRUD

### Day 2: Estimation + GitHub Action + Polish

**Block 5: Estimation API**
- [ ] `POST /estimate` endpoint with estimation logic
- [ ] `services/estimation.py` — compute delta using billing baselines
- [ ] API key middleware (simple bearer token)
- [ ] `GET /estimates` endpoint for PR impact log

**Block 6: GitHub Action**
- [ ] `action/action.yml` + TypeScript scaffold
- [ ] Diff parser (git diff → changed file paths)
- [ ] Service mapper (read .costcast.yml, match paths)
- [ ] Change classifier (infra/application/config/mixed)
- [ ] API client (POST metadata to /estimate)
- [ ] PR comment formatter + poster
- [ ] CI check status (pass/fail)
- [ ] Bundle with ncc

**Block 7: Integration + Polish**
- [ ] PR Cost Impact Log page (`/dashboard/estimates`)
- [ ] Test end-to-end: open PR in test repo → action runs → comment appears → shows in dashboard
- [ ] CUR ingestion endpoint (POST /ingest) — ready for real data
- [ ] Spike detection on charts (highlight anomalies, link to commits)
- [ ] Deploy: both API (FastAPI) and web (Next.js) to Vercel as `experimentalServices` on project `yc-2026`

---

## Seed Data: Acme Corp

| Service | Monthly Cost | Pattern | Story |
|---------|-------------|---------|-------|
| auth-service | $2,300 | Spike Mar 15 | Commit added N+1 query → 40% spike for 3 days |
| payment-api | $4,100→$5,800 | Growing | Traffic growth + new payment provider |
| media-pipeline | $800-$3,200 | Volatile | Batch processing, spikes on upload days |
| notification-svc | $450 | Flat | Stable — "not everything is a problem" |

Resource types per service: EC2, RDS, Lambda, S3 with realistic proportions.
~50 commits with realistic messages tied to file paths that map to services.

---

## Demo Flow

1. Open dashboard → 4 services with costs, trends, sparklines
2. Click auth-service → time series with spike on March 15
3. Click spike → commits that caused it (Sarah's N+1 query)
4. Show PR comment → "The Action estimated +$940/month. Gate would've flagged it."
5. Show estimates log → estimated vs. actual over time

---

## Verification

1. `cd api && uvicorn app.main:app --reload` → API at localhost:8000
2. `cd web && pnpm dev` → Dashboard at localhost:3000
3. Seed data visible in dashboard
4. Click through: overview → service detail → spike → commits
5. GitHub Action: open PR in test repo → comment appears <60s
6. Estimate shows in dashboard PR Impact Log

---

## What's Cut from MVP

- Multi-tenant auth
- Real CUR ingestion from S3 (endpoint exists, not wired to S3)
- GitLab CI
- Budget alerts
- IDE extension
- Multi-cloud
