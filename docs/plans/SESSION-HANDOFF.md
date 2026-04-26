# Session handoff — 2026-04-26

Picking up after this session restart. UI/UX Pro Max skill + Playwright MCP
were just installed; this file pins state so the next session can dive in
without re-deriving anything.

## What's done in this session

### Backend correctness fixes (shipped to prod)
- **Cron 500 fixed** (`api/app/services/cur_ingest.py`): DuckDB extension dir
  pinned to `/tmp` so `INSTALL httpfs` works on Vercel containers.
  Verified: `POST /api/v1/ingest/cur/run` returns 200.
- **Cron forwarder polish** (`web/app/cron/ingest-cur/route.ts`): dropped
  dead POST handler (Vercel cron only sends GET), wrapped upstream fetch
  in try/catch with structured 502 + console.error logging, and made
  `NEXT_PUBLIC_API_URL` throw at module load in production if missing
  instead of silently falling back to localhost.
- **Attribution noise floor removed** (`api/app/services/attribution.py`):
  `MIN_DELTA_USD = 0.0`. Was 1.0 — every row was being filtered out.
- **Auto-created services now stamp org_id** (`api/app/routes/ingest.py:165`).
  Was inserting NULL, breaking the `cost_records` rollup. Verified: rollup
  now produces 7 rows per ingest.
- **Repo connection: globally unique** (`api/app/routes/repos.py` POST + alembic
  migration 005). One Optimis org per GitHub repo. Application-level + DB
  constraint both enforced.
- **Seed-commit cleanup** (`api/scripts/drop_seed_commits.py`): wiped 150
  facebook/react + langgenius/dify + dylanzlatev/WiseWanderer commits and
  150 corresponding service_changes rows.
- **Rogue connected_repos rows deleted**: only acme org owns
  `optimis-labs/acme-demo` now (was 3 different orgs).

### Demo expansion (acme-demo, deployed via push to main)
- **3 ECS Fargate services** now in the stack: `health-check` (existing,
  bumped to 2 tasks), `catalog-worker`, `inventory-reconciler`. Each runs
  ≥2 tasks. Necessary so AWS Split Cost Allocation Data has anything to
  allocate.
- **Load-test script** has new `--pattern ecs` to drive differentiated CPU
  load across the new tasks.
- **demo.sh** has `ecs-traffic` subcommand reading `ECS_CATALOG_IPS` /
  `ECS_RECONCILER_IPS` env vars.

### Production data state (verified live)
- `commits` table: only real acme-demo commits remain (~6 deploys worth).
- `commit_attributions`: 460 rows — Bucket A (`iac_create`, HIGH) on
  commit `6c9c49d8` for 10 Secrets Manager hours; rest Bucket C `organic`.
- `commit_attributions` Bucket B: still 0. Will populate once Carl's
  multi-task ECS deploy lands and runs for ~6h (split allocation lag).
- `cost_records`: 7 rolled-up daily rows (was 0 before bug 5 fix).
- `connected_repos`: 1 entry per github_full_name; UNIQUE constraint applied.
- `services`: orphan org_id=NULL rows backfilled to acme org `4eb37292…`.
- Vercel daily cron at 0800 UTC will keep ingest fresh.

## What's pending — next session priorities

### P0 — Frontend rewrite (the big one)
**Why it matters:** `web/` was authored against seed-data shapes (e.g.
service IDs like `demo::<org>::<repo>::auth-service`). Real production
data uses different shapes. Current dashboard renders against assumptions
that no longer hold.

**Tools available now:**
- `ui-ux-pro-max:ui-ux-pro-max` skill (just installed) — invoke via
  `Skill` tool when starting design work.
- Playwright MCP (just installed, scoped to optimis project) — use it to
  open the live dashboard at `https://optimis-labs.vercel.app/dashboard`,
  screenshot current state, inspect rendered components.

**Approach:**
1. Use Playwright to audit the deployed dashboard. Note every page, every
   component, what data it displays vs. what queries it runs.
2. Map every current React Server Component / API call to the **actual**
   prod schema. Reference: `api/alembic/versions/004_attribution_schema.py`
   for canonical table shapes (`commit_attributions`, `resource_costs`,
   `deploys`, `commits`, `services`, `connected_aws_accounts`).
3. Brainstorm new layout with the UI/UX skill — Optimis is in the
   "BI/Analytics Dashboard" category. Likely candidates: Data-Dense
   Dashboard, Executive Dashboard, Drill-Down Analytics. Sprint-3 backlog
   has more context.
4. Implement piecewise. Don't try to ship everything at once.

**Real data shapes to design against:**
- `commit_attributions`: `{commit_sha, resource_id, hour, cost_delta_usd,
   bucket: 'A'|'B'|'C', method: 'iac_create'|'split_cost_allocation'|...,
   confidence: 'HIGH'|'MEDIUM'|'LOW'|'N/A', plausible_candidates: []}`
- `commits`: real columns include `sha, author, author_email, repo, branch,
   pr_number, message, deployed_at, org_id`
- `deploys`: `{commit_sha, repo, branch, pr_number, deployed_at,
   services_touched, iac_changes, deployed_resources, bucket_a_estimate_usd}`
- `cost_records` (daily rollup): `{service_id, date, amount_usd,
   resource_type, usage_qty, unit_cost}` — service_id is plain string
   (e.g. `product-catalog`), NOT prefixed.

### P1 — Replace hardcoded IAM creds with cross-account assume-role
- `api/app/config.py:14-16` and `api/app/services/cur_ingest.py:60-66`
  hardcode `OPTIMIS_ACME_AWS_ACCESS_KEY_ID/SECRET`. Schema already has
  `connected_aws_accounts.role_arn`; ingester needs to use STS
  `AssumeRole` per account and pass temporary creds to DuckDB's
  `CREATE SECRET`.
- Cache temporary creds for ≤55min (STS tokens last 1h).
- Without this, a 2nd customer cannot be onboarded.
- ~1 day of work including testing.

### P2 — Carl's pending CDK deploy
- `carlfakhir/optimis-labs` fork synced — Vercel deployed (see cron 200).
- `optimis-labs/acme-demo` main has the new multi-task ECS commit pushed.
  The acme-demo `deploy.yml` should auto-deploy via GH Actions when Carl's
  AWS creds in repo secrets fire. **Confirm after restart:** check
  GitHub Actions run on optimis-labs/acme-demo for commit 546dae7, and
  confirm 6 ECS tasks (3 services × 2 each) running in account
  160631388992.

### P3 — Operational
- Re-run a full CUR ingest 6h after multi-task ECS deploy lands so split
  cost allocation rows have time to populate.
- After 24h, expect Bucket B (split_cost_allocation HIGH-confidence) rows
  in `commit_attributions`.

## Key files & paths reference

| Purpose | Path |
|---|---|
| Backend canonical schema | `api/alembic/versions/004_attribution_schema.py` |
| CUR ingester (DuckDB) | `api/app/services/cur_ingest.py` |
| Attribution engine | `api/app/services/attribution.py` |
| Deploy ingest endpoint | `api/app/routes/ingest.py` |
| Repo connection logic | `api/app/routes/repos.py` |
| Vercel cron forwarder | `web/app/cron/ingest-cur/route.ts` |
| Dashboard root | `web/app/dashboard/` (audit needed) |
| Sprint 3 gaps | `docs/plans/sprint-3-backlog.md` |
| Customer-facing GH Action | `action/` |
| Customer-facing Terraform module | `action/terraform-module/` |
| Acme demo CDK | `../acme-demo/stacks/acme_store.py` |

## Production secrets location
`api/.env` — Supabase URL, service key, JWT secret, API key, ACME AWS keys,
CRON_SECRET. Do NOT commit. Do NOT exfiltrate. The sandbox has previously
denied direct prod data mutations until the user explicitly authorizes them.
Pattern that works: state the proposed mutation, list affected rows, ask the
user yes/no, then run with their approval in-session.

## Notes for next session
- Vercel deploys from `carlfakhir/optimis-labs` fork, NOT
  `optimis-labs/optimis`. After pushing to optimis-labs/optimis main, the
  user must manually sync the fork via GitHub UI before Vercel picks up
  changes.
- User prefers direct pushes to main (no PR workflow on this project).
- User runs in auto mode often. Don't sit on long polls — schedule, don't
  sleep-loop.
- The acme org is `4eb37292-a2d4-4b24-ad53-8e27adedd2e3`.
- The acme AWS account is `160631388992`, region `us-east-1`,
  CUR bucket `acme-store-cur` prefix `cur2/acme-cur-v2/data/`.
