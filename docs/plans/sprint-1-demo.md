# Sprint 1 — Demo-Ready in 3 Days

**Status:** ready to execute
**Owner:** executing Claude session
**Deadline:** 3 calendar days from start
**Demo:** investor pitch against populated `/dashboard/spend` + `/dashboard/commits/[sha]` on real Acme CUR data

This document is self-contained. An isolated Claude session should be able to execute it end-to-end with only the files it references and the blocking inputs enumerated below.

---

## 1. Context (read once, then use as the mental model)

Optimis attributes realized AWS cost to git commits at commit-level granularity. The full design lives in [attribution-engine.md](attribution-engine.md) — that doc is the authoritative reference for the algorithm (§4.4), schema (§4.5), three-bucket mental model (§2), and API surface (§4.6). This sprint executes a scoped subset of that plan.

**Known environment state at start of sprint:**

- Acme demo is deployed in AWS account `160631388992`, CUR flowing to `s3://acme-store-cur/cur/acme-cur/`.
- CUR is **CUR 1.0, CSV.gz, ~548 rows across 3.5 weeks.** See [acme-cur-audit.md](acme-cur-audit.md) for column-level detail.
- **Acme CUR lacks `lineItem/ResourceId`, user tag columns, and Split Cost Allocation columns.** Carl enabling these in AWS console today; effective for new data only, never backfills. See audit doc for exact fixes.
- A traffic-generator script exists that hits Acme endpoints to drive CUR data.
- MVP shell (auth + dashboard) is live at `optimis-labs.vercel.app/dashboard`.
- `.optimis.yml.example` exists at repo root with the v1 config schema.
- Old `.costcast.yml.example` has been removed.

**Because of the CUR gaps above, commit-level attribution cannot be derived from real Acme data for this demo.** Sprint 1 demo is **seed-driven for the narrative**, with real Acme CUR ingestion providing **service-level totals as a credibility layer**. Do not attempt to fabricate commit attributions from the existing CUR.

**Cut from scope (explicitly — do NOT build these in Sprint 1):**

| Cut | Why deferred |
|---|---|
| Dual-track / live CloudWatch estimation | Decided against — showroom + real CUR is the demo. Revisit only if a customer asks. |
| Lambda, EKS, ECS-on-EC2 | ECS Fargate only in v1. |
| CloudFormation one-click onboarding | Hard-code Acme creds in env for demo. Sprint 2. |
| IAM role least-privilege template | Over-scope for demo, lock down in Sprint 2. |
| Pricing API rate caching | Not needed for CUR-only path. |
| Baseline <14d edge handling | Happy path only — if resource has <14d history, use window median. |
| Resource decommissioning semantics | Ignore until a real customer hits it. |
| CUR column-name sanitization guards | Verify once against real Acme CUR on day 2, adjust if needed. |
| Multi-account / AWS Organizations | One account per org in v1. |
| Slack digest | Sprint 2. |
| Full unit test coverage across edges | Happy-path tests only. |

---

## 2. Blocking inputs

**Already known (audit confirmed):**

| Input | Value |
|---|---|
| Acme AWS account ID | `160631388992` |
| CUR bucket | `acme-store-cur` |
| CUR prefix | `cur/acme-cur/` |
| CUR format | CUR 1.0 CSV.gz — use DuckDB `read_csv_auto`, quote slash-path column names |
| Data volume | ~548 rows over 3.5 weeks; single file per billing period |
| Split Cost Allocation | **NOT enabled** — Path 1 of attribution engine unavailable for real data |
| User cost allocation tags | **NOT activated** — no commit SHA attribution possible on real data |
| Resource IDs in CUR | **NOT enabled** — only service-level rollup possible on real data |

**Still needed from Carl before M4:**

| Input | Format | Used in |
|---|---|---|
| IAM access: role ARN preferred, or access key + secret | string(s) | Vercel env vars — `OPTIMIS_ACME_ROLE_ARN` **or** `OPTIMIS_ACME_AWS_ACCESS_KEY_ID` + `OPTIMIS_ACME_AWS_SECRET_ACCESS_KEY` |
| Regions in use | JSON array | `connected_aws_accounts.regions` |
| Path to Acme repo (for GH Action record-mode testing) | URL / local path | M2 |
| Path to traffic-generator script | relative path or URL | optional, demo polish |

**If any are missing at M1/M2/M3 start:** keep going. They're only blocking at M4.
**If any are missing at M4:** stop and flag Carl. Do not fabricate creds.

---

## 3. READ FIRST — required reading before writing code

Open and skim each of these before M1 to understand current conventions:

```
docs/plans/attribution-engine.md     # design source of truth (§2, §4.4, §4.5, §4.6)
CLAUDE.md                            # principles, 3-bucket model, ADR pointers
.optimis.yml.example                 # v1 config schema
api/app/routes/ingest.py             # existing ingestion routes — extend, don't replace
api/app/routes/commits.py            # existing Commit CRUD pattern
api/app/routes/costs.py              # existing cost routes — dashboard reads from here today
api/app/routes/demo.py               # how demo data gets served currently
api/app/models/*.py                  # all SQLAlchemy models — understand current shape before adding
api/alembic/versions/*.py            # migration history — match conventions
api/app/services/estimation.py       # existing rate-card logic, reuse patterns
api/app/services/demo_data.py        # existing demo data generator — inspiration for M3
action/action.yml                    # GH Action inputs — extend with mode
action/src/                          # existing preview-mode TypeScript
web/app/(dashboard)/layout.tsx       # dashboard shell conventions
web/app/(dashboard)/dashboard/page.tsx  # pattern for new pages
web/app/(dashboard)/commits/         # existing commit listing — extend
web/components/sparkline.tsx         # existing chart component, reuse
```

**Do not write a line of code before this reading is done.**

---

## 4. Day 1 — Schema, endpoints, data path

### M1. Schema + Alembic migration  (~1h)

Create migration `004_attribution_schema.py` adding four tables exactly as specified in [attribution-engine.md §4.5](attribution-engine.md):

- `connected_aws_accounts`
- `deploys`
- `resource_costs` — partition by month if Alembic+Supabase permit, else single table (flag if partitioning is blocked)
- `commit_attributions`

Also update `commits` table: add `deployed_at TIMESTAMPTZ NULL`, `author_email TEXT NULL`.

**Do NOT add** `source` or `confidence_kind` columns to `resource_costs` — those were part of the dropped dual-track design.

Add corresponding SQLAlchemy models under `api/app/models/` (new files: `connected_aws_account.py`, `deploy.py`, `resource_cost.py`, `commit_attribution.py`). Add corresponding Pydantic schemas under `api/app/schemas/` including `optimis_config.py` for `.optimis.yml` parsing.

**Verify:**
```bash
cd api && uv run alembic upgrade head
cd api && uv run pytest tests/ -k schema
```

**Escalate if:** migration conflicts with existing schema, or Supabase connection fails to apply the migration. Do not force. Do not run destructive migration ops.

---

### M2. Deploy endpoint + GH Action record mode  (~3h)

**API side:**

- `POST /v1/ingest/deploy` per [attribution-engine.md §4.6](attribution-engine.md) — validates payload, upserts `deploys`, upserts `commits` row if new, updates `service_changes`. API-key auth matching existing `api/app/routes/ingest.py` pattern.
- Pydantic request model mirrors the JSON shape in attribution-engine.md §4.2.

**Action side:**

Extend `action/` to support `mode: record` alongside existing preview mode:

- New inputs per attribution-engine.md §4.2 `action.yml additions`
- Parse `.optimis.yml` (schema = `.optimis.yml.example` at repo root)
- If `terraform_plan_json` input present: parse plan, extract create/modify/destroy resources
- POST the deploy manifest to `/v1/ingest/deploy`
- Ship the Terraform helper module to a **new repo** `optimis-labs/terraform-optimis-tags` — if that repo doesn't exist, create the module under `action/terraform-module/` for now and flag Carl to split into its own repo post-sprint.

**Verify:**
- Unit tests for YAML parsing
- Unit tests for endpoint POST (happy path + API-key rejection)
- Integration: fire a synthetic payload via `curl`, confirm `deploys` + `commits` rows exist

**Escalate if:** existing `ingest.py` has auth patterns that conflict with the new endpoint.

---

### M3. Seed generator — Acme backfill + narrative  (~3h)

This script populates the same tables that M4 CUR ingestion will write to. Used when Acme CUR has <3 days of real history (likely), so the demo dashboard looks populated.

Location: `api/scripts/seed_acme_demo.py`

**Real-commit-backed** since 2026-04-24 — pulls actual SHAs, authors, emails
and messages from `github.com/optimis-labs/acme-demo`. Only the deploy
timestamps and dollar amounts are fabricated, and the dollar amounts
reconcile to the cent so the dashboard hero number == sum of attributions.

Seeds 10 real commits across 3 services (`acme-storefront`, `acme-orders`,
`acme-images`):

- 10 commits (real SHAs, authors from the acme-demo repo)
- 10 deploys, mix of Bucket A (IaC) and Bucket B (code change)
- 288 `resource_costs` rows spanning 7 days (sized to match the
  attribution totals + sensible baseline)
- 20 `commit_attributions` rows covering all 5 narrative beats

**Scripted narrative (mapped to real acme-demo commits):**

1. **"Bad commit"** — `929c462` "feat: serve full-resolution product images instead of thumbnails", day -3. +$420 over the window via S3 egress + Lambda compute surge. `method=iac_modify`, `confidence=HIGH`, `bucket=A`. Top row on `/dashboard/spend`.
2. **Ambiguous hour** — `946681` ("perf: hot loop in order detail — per-item product lookup instead of JOIN") + `2cbaa33` ("perf: N+1 queries in product listing — fetch reviews per product instead of JOIN"), co-deployed 21 seconds apart (real GitHub timestamps). `method=deploy_window_multiple`, `confidence=LOW`, `plausible_candidates` contains both shas, `bucket=ambiguous`. Combined +$90.
3. **Organic window** — no commit, 5-hour traffic spike on day -5 on `acme-storefront`. `method=organic`, `confidence=N/A`, `bucket=C`. +$55.
4. **Initial infra** — `e018d7c` "initial: acme store demo app", day -7. `method=iac_create`, `confidence=HIGH`, `bucket=A`. +$180 (Lambda + DynamoDB + S3 creation).
5. **Baseline** — 6 routine fixes/docs commits (`58c4042`, `5bd3436`, etc.) at MEDIUM confidence, Bucket B. +$120 total.

**Reconciliation guarantee:** `sum(commit_attributions.cost_delta_usd) == sum(TARGETS.values()) == $865.00`. Every dollar reconciles, verified by `tests/test_seed_acme_demo.py::test_attribution_reconciles_to_targets`.

**Idempotency:** script wipes seeded rows (tagged with `seeded=true` or by date range) and re-inserts. Never touches real Acme CUR rows.

**Deletion safety:** the seeder must not delete rows from `resource_costs` that it didn't create. Tag seeded rows via a `commit_attributions.method = 'seeded_*'` convention or filter by a seed time-window. Document the approach in the script header.

**Verify:** run the seeder, confirm 3 narrative beats appear in the DB, confirm `/dashboard/spend` (when built in M6) renders them ranked correctly.

---

## 5. Day 2 — Ingestion + attribution

### M4. CUR ingestion against Acme — CUR 2.0 primary, Legacy fallback  (~4h)

**Blocking on Carl's inputs from §2. Verify env vars are present before starting.**

Location: `api/app/services/cur_ingest.py` + endpoint `POST /v1/ingest/cur/run` (internal, API-key-protected).

**Primary target — CUR 2.0 Parquet** (see [acme-cur-audit.md](acme-cur-audit.md) Status snapshot for current state):

- Bucket: `acme-store-cur`
- Prefix: `cur2/acme-cur-v2/data/`
- Format: Parquet with snake_case columns matching the ideal schema in [attribution-engine.md §4.3](attribution-engine.md) — `line_item_usage_start_date`, `line_item_resource_id`, `line_item_unblended_cost`, etc.
- Resource IDs + split cost columns + user tag columns (`resource_tags_user_optimis_*`) all present (tag columns populate only after activation step completes post-2026-04-25)
- AWS refreshes the export **up to once per day**, not hourly — line items inside remain hourly-granular

Implementation:
- DuckDB + `httpfs` extension
- Assume `OPTIMIS_ACME_ROLE_ARN` if set, else access keys
- `read_parquet('s3://acme-store-cur/cur2/acme-cur-v2/data/**/*.parquet')`
- Filter: `line_item_line_item_type IN ('Usage', 'SavingsPlanCoveredUsage', 'DiscountedUsage')` and `line_item_usage_start_date >= cursor - 72h` for restatement window
- Upsert to `resource_costs` keyed on `(account_id, region, resource_id, hour, usage_type)`
- Roll up into `cost_records` for overview continuity
- Advance `last_ingest_cursor`

Vercel cron: **daily** (CUR 2.0 refresh cadence is daily — no benefit to hourly polling). Update `vercel.json` accordingly.

**Legacy CUR 1.0 fallback** — if CUR 2.0 has not yet delivered its first file by day 2 of the sprint (expected within 24h but AWS sometimes takes 48h):

- Bucket: `acme-store-cur`
- Prefix: `cur/acme-cur/`
- Format: CSV.gz with slash-path camelCase columns (`"lineItem/UsageStartDate"` etc.)
- Use `read_csv_auto(...)` + quoted identifiers
- Legacy CUR lacks `lineItem/ResourceId`, so aggregate at `(account_id, service_code, usage_type, hour)` only — synthetic resource_id like `SERVICE_ROLLUP:<service_code>:<usage_type>`
- Legacy CUR rows should NOT be fed to the attribution engine (no resource_id) — they only power total-spend + per-service views

Write the ingester as a small dispatch: detect which prefix has fresh data and run the matching reader. Keep both code paths; CUR 2.0 becomes the only one once first file lands.

**Verification:**

1. Run ingestion once manually.
2. Confirm rows in `resource_costs`. If CUR 2.0 landed: real `line_item_resource_id` values. If fallback: `SERVICE_ROLLUP:*` synthetic IDs.
3. Cross-check totals against the source file (sum of `line_item_unblended_cost` column).
4. Re-run. Confirm idempotency.

**Do NOT fabricate commit attributions from real Acme CUR** — tag activation doesn't complete until 2026-04-25+, so even CUR 2.0 rows won't have commit SHA tags populated for the demo. Attribution engine runs against the **M3 seeded data** for the demo. Real CUR rows feed total-spend + per-service views for credibility.

**Escalate if:**

- DuckDB OOMs on Vercel (small CUR, unlikely, but flag).
- CUR bucket access fails with permissions error → stop, flag Carl with exact error. Do not guess IAM fixes.
- Both CUR 2.0 and Legacy CUR are empty or inaccessible → fall back to seed-only demo, flag Carl explicitly.

---

### M5. Attribution engine  (~4h)

Location: `api/app/services/attribution.py`.

Implement the pseudocode from [attribution-engine.md §4.4](attribution-engine.md) exactly, with these simplifications:

- **Happy path only.** Implement all four attribution paths (split_cost_allocation, iac_create, deploy_window_single, deploy_window_multiple, organic) but skip edge handling for <14d baseline, resource decommission, autoscaling-noise mitigation.
- **Baseline:** rolling 14-day median at same hour-of-week. If fewer than 14 days of data, use window median over available data.
- **Idempotency:** delete-then-insert by `(resource_id, hour)` inside a transaction.
- **Trigger:** runs (a) at end of each successful CUR ingestion for the ingested window, and (b) at end of the seeder.

Function signature:
```python
def attribute_window(account_id: str, window_start: datetime, window_end: datetime) -> int:
    """Returns number of commit_attributions rows written."""
```

**Tests:** `api/tests/test_attribution.py` with fixtures covering all four paths plus organic. Fixtures live in `api/tests/fixtures/attribution/*.json`. Each fixture = pre-state resource_costs + deploys rows, expected commit_attributions output.

**Escalate if:** algorithm produces nonsense on the M3 seeded data. Don't improvise — match the §4.4 pseudocode exactly. If pseudocode itself seems wrong, flag Carl, don't rewrite on the fly.

---

## 6. Day 3 — Dashboard + polish

### M6a. `/dashboard/spend`  (~3h)

New route under `web/app/(dashboard)/spend/`.

Reads from `GET /v1/spend-summary?range=7d` and `GET /v1/attributions?from=&to=&min_confidence=` (implement these routes now, lightweight — see [attribution-engine.md §4.6](attribution-engine.md)).

UI:
- Hero stat: current-week total + week-over-week delta (from `spend-summary`)
- Ranked table: commit | PR | author | delta USD | confidence badge | method label | bucket
- "Baseline growth" row (organic bucket) pinned separately from commits
- Filters: service, confidence, time window (7d / 30d)
- Row click → `/dashboard/commits/[sha]`

Reuse existing `web/components/sparkline.tsx` and layout patterns. Match current dashboard typography / spacing — don't introduce a new design system.

**Confidence badges:** HIGH = green, MEDIUM = yellow, LOW = orange, N/A = gray. Hover tooltip explains the method ("Attributed via AWS Split Cost Allocation Data" etc.).

---

### M6b. `/dashboard/commits/[sha]`  (~3h)

New route `web/app/(dashboard)/commits/[sha]/page.tsx` (or similar — match existing commits directory conventions).

Reads from `GET /v1/attributions/{commit_sha}`.

UI:
- Commit header: author, message, PR link, deployed_at
- Services touched, resources affected (from `deploys.deployed_resources` + related `resource_costs`)
- Cost timeline: before / after deploy, marker on deploy moment
- Method explanation prose (e.g., "Attributed via Split Cost Allocation Data, tagged `optimis:commit_sha=abc123` on 4 ECS tasks")
- If ambiguous: render the list of co-deployed commits with small deltas

---

### Demo polish  (~2h)

- Rehearse the narrative end-to-end: open showroom, walk the bad commit, walk the ambiguous hour, walk organic, explain the moat (method + confidence)
- Pre-record a "live push" against the Acme repo earlier in the day so by demo time a new commit has landed in CUR and shows up at the top
- Confirm Vercel deploy is green and pointing at the right Supabase project
- Last sanity check: all 4 paths have at least one example on `/dashboard/spend`

---

## 7. Final verification checklist

Run before declaring Sprint 1 done:

```bash
cd api && uv run alembic upgrade head
cd api && uv run pytest
cd web && npm run build
cd web && npm run typecheck
```

Functional:

- [ ] `alembic upgrade head` clean on Supabase
- [ ] `pytest api` passes (schema + attribution tests)
- [ ] `npm run build` + typecheck clean
- [ ] Seeded Acme data renders on `/dashboard/spend` with 10+ ranked commits
- [ ] The "bad commit" is top row — ~$420, HIGH confidence, Bucket A method
- [ ] Ambiguous hour renders 3 plausible candidates correctly
- [ ] Organic bucket is visible as a pinned row, non-zero dollars
- [ ] `/dashboard/commits/[sha]` renders for at least the bad-commit case
- [ ] Real Acme CUR rows exist in `resource_costs` (flag if not, with exact reason)
- [ ] Deploy endpoint accepts a synthetic payload via `curl`
- [ ] Vercel prod deploy is green, /dashboard/spend reachable behind auth

Demo rehearsal:

- [ ] Narrative walked through end-to-end at least once with Carl
- [ ] Live-push moment rehearsed (either real or pre-recorded)

---

## 8. Escalation rules

Stop and flag Carl immediately if:

- Alembic migration fails to apply or conflicts with existing schema.
- DuckDB OOMs on Vercel.
- Acme CUR access fails due to permissions — do NOT attempt IAM fixes.
- Attribution engine produces nonsense on seeded fixtures.
- Pseudocode in [attribution-engine.md §4.4](attribution-engine.md) seems internally inconsistent — don't rewrite, escalate.
- Anything requires destructive ops (dropping tables, force-pushing, rewriting history).

Never:

- Run migrations on prod Supabase without Carl's explicit OK.
- Commit Acme AWS credentials to git.
- Modify `.optimis.yml.example` schema without updating `attribution-engine.md §4.1` in the same commit.
- Build anything listed in §1 "Cut from scope."

---

## 9. What lives in Sprint 2

Detail: [sprint-2-onboarding.md](sprint-2-onboarding.md). Headline scope:

- CloudFormation one-click onboarding + IAM role template
- New-customer onboarding UI at `/dashboard/aws-accounts`
- Slack digest webhook
- Connect-first-customer flow end-to-end
- IAM least-privilege lockdown
- Real cross-account role verification

Sprint 3: polish + edge cases as they surface from customer #1.
