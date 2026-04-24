# Optimis — Attribution Engine Build Plan

**Status:** design complete, unbuilt
**Prereq:** MVP on seed data (see `mvp-build-plan.md`) is mostly shipped — auth + dashboard shell live as of 2026-04-12
**Goal:** replace seed data with real AWS CUR ingestion and attribute cost movement to specific git commits end-to-end
**Target milestone:** working demo against a real AWS account running a real public OSS workload (Dify on ECS Fargate)

This plan is the **design source of truth** for the attribution layer. Execution is broken into sprints:

- **Sprint 1 (3 days, demo-ready):** [sprint-1-demo.md](sprint-1-demo.md). Attribution over real Acme CUR, scoped subset.
- **Sprint 2 (post-demo, onboarding):** [sprint-2-onboarding.md](sprint-2-onboarding.md). CloudFormation, new-customer flow, Slack digest.
- **Sprint 3 (polish):** edge cases surfaced by customer #1.

Isolated agent sessions should execute from the sprint docs, which reference this document for algorithm (§4.4), schema (§4.5), API shape (§4.6), and the three-bucket mental model (§2). Sprint docs enumerate explicit scope cuts.

---

## 1. Problem statement

**Primary JTBD:** "When AWS bill moves, tell me which commit or PR caused it, so I can have a specific conversation with a specific person."

**What this means concretely:** an engineering manager opens Optimis Monday morning, sees "AWS cost up $8.1k week-over-week," and the dashboard ranks commits by how much each one drove the delta — with confidence scores and the methodology used for each attribution.

**Deferred JTBDs (not this plan):**
- Pre-deploy cost estimation (Infracost territory — PR comment estimator is step 2 in the existing `action/`; keep it shipping but don't invest further in v1)
- Team-level chargeback (CloudZero/Vantage territory)
- Per-feature cost decomposition via decorators/OTEL (v2+)

**Why this wedge:** prior-art research (CloudZero, Vantage, Kubecost, Infracost, AWS Cost Categories, Apptio, Finout, Datadog CCM) confirms **no mainstream tool attributes realized AWS cost to specific git commits when multiple commits hit the same resource.** Every incumbent collapses to service/team/tag. Commit-level attribution is a real gap.

---

## 2. Mental model: three buckets

Costs exist at the **resource level** (one EC2, one RDS, one Lambda). Resources are long-lived and shared. "Commit X caused $Y" is not well-defined in general. It's only cleanly defined in specific cases. Every cost delta falls into one of three buckets; each needs a different attribution mechanism.

### Bucket A — Infrastructure creation/modification
Commit adds/modifies/removes an AWS resource via IaC (Terraform, CDK, Pulumi, CloudFormation). The delta is 100% attributable to that commit.

**Mechanism:** parse the IaC plan output at CI time, map each `create`/`modify`/`destroy` to a cost delta using the AWS Pricing API. Tag the resource on apply with `optimis:created_by_commit=<sha>` and `optimis:last_modified_by_commit=<sha>`. CUR rows then carry commit provenance directly.

**Confidence:** HIGH.

### Bucket B — Usage/efficiency drift on existing resources
The resource already existed. Infra didn't change. But a commit changed the code running on it — queries got slower, a new cron fires more often, a loop now hits S3 per-request. Cost on the resource rose without any infra change.

**Mechanism (state of the art, nobody has productized for commit-level):**
1. Tag containerized workloads with commit SHA at deploy time (ECS task definition tags, EKS pod labels, Lambda version tags)
2. Enable **AWS Split Cost Allocation Data** — AWS's hourly per-task cost split feature for ECS/EKS, weighted by CPU and memory
3. Aggregate CUR rows by commit SHA → per-commit hourly cost, directly

When commit A deploys at 9am, B at 12pm, C at 3pm on the same service:
- 9am–12pm tasks tagged `sha=A` → their hourly split = A's contribution
- 12pm–3pm tasks tagged `sha=B` → B's contribution
- 3pm+ tasks tagged `sha=C` → C's contribution

When multiple commits deploy in the same hour → bundle them and surface all as plausible candidates. Do not force a split. Show human the deploy sequence and let them judge.

**Confidence:** MEDIUM to HIGH depending on SHA-tag coverage and autoscaling noise.

### Bucket C — Organic drift
Cost rose. No deploy in the window. User traffic grew, AWS changed pricing, someone clicked in the console. This is not a commit's fault.

**Mechanism:** explicit "organic growth" bucket on the dashboard. Do not attribute to any commit. In fact, >50% of cost movement at steady state is Bucket C. The product must make this feel like insight ("your traffic is growing, here's where") not failure.

**Confidence:** N/A (not a commit attribution).

---

## 3. Architecture overview

```
┌──────────────────────────────────────────────────────────────────┐
│  IDE / push  →  PR opened  →  CI runs  →  merged to main        │
│     ↓             ↓              ↓            ↓                  │
│     -         GH App         GH Action    GH Action              │
│                reads diff    records      injects commit SHA     │
│                + .optimis.yml deploy      into Terraform vars    │
│                → PR comment   manifest    / ECS task def tags    │
│                (Bucket A     → POST       at apply time          │
│                 preview)      /ingest/                           │
│                               deploy                             │
└──────────────────────────────────────────────────────────────────┘
                                  ↓
┌──────────────────────────────────────────────────────────────────┐
│  AWS account (customer's)                                        │
│                                                                  │
│    Resources run → accrue cost → CUR Parquet → customer's S3     │
│    Split Cost Allocation Data enabled on ECS/EKS                 │
│    Resources tagged with optimis:commit_sha                      │
└──────────────────────────────────────────────────────────────────┘
                                  ↓
┌──────────────────────────────────────────────────────────────────┐
│  Optimis (Vercel + Supabase)                                     │
│                                                                  │
│    Hourly cron → pulls CUR Parquet from customer S3              │
│              → DuckDB parse → upsert to cost_records +           │
│                resource_costs tables                             │
│              → attribution engine runs                           │
│              → writes commit_attributions with confidence        │
│                                                                  │
│    Dashboard reads from Postgres. No websockets.                 │
│    Slack digest fires from attribution engine output.            │
└──────────────────────────────────────────────────────────────────┘
```

**Cadence:** hourly batch. AWS CUR updates hourly and restates for up to 3 days. Anything "live" is fake. Dashboard auto-refreshes on navigation; no push.

---

## 4. Component specifications

### 4.1 `.optimis.yml` — customer-declared config

Committed to customer repo root. Bridges code and cloud. Parsed by the GitHub Action and by the attribution engine.

```yaml
# .optimis.yml
version: 1

services:
  api-service:
    paths:
      - "services/api/**"
      - "shared/api-utils/**"
    aws:
      ecs_services: ["api-prod"]         # ECS service names
      rds_instances: ["api-db-prod"]     # RDS identifiers
      lambda_functions: ["api-*"]        # glob
      s3_buckets: ["api-uploads-prod"]
      tags_match:                        # resources matching any of these tags
        - { Project: "api", Env: "prod" }

  worker:
    paths: ["services/worker/**"]
    aws:
      ecs_services: ["worker-prod"]
      sqs_queues: ["jobs-*"]

attribution:
  threshold_alert_usd: 500    # alert on commit deltas above this
  organic_bucket_label: "Baseline growth"
  confidence_floor: "low"     # suppress attributions below this in digest

infrastructure:
  iac_tool: "terraform"        # terraform | cdk | pulumi | none
  terraform_plan_artifact: "terraform.plan.json"  # path after `terraform show -json`
```

**Schema validation:** Pydantic model in `api/app/schemas/optimis_config.py`. GitHub Action also validates before POST.

**Compatibility note:** existing seed data has `services.repo_paths` and `services.aws_tags`. New schema is a superset — the Action translates `.optimis.yml` to the existing DB shape on first deploy-record POST, upserting services.

### 4.2 GitHub Action — `optimis-labs/record-deploy@v1`

**This is a new sub-action.** The existing `action/` does PR-time estimation. We add a second use case: **deploy recording** on push-to-main or release events.

Two execution modes controlled by the `mode` input:
- `mode: preview` — existing PR estimator behavior (no change)
- `mode: record` — new behavior, runs on push-to-main or post-deploy

#### `mode: record` responsibilities

1. **Parse `.optimis.yml`** — determine which services this commit could have touched based on changed files.
2. **Detect deploy intent:**
   - If invoked after a `terraform apply` step: read the plan JSON, extract resource create/modify/destroy.
   - If invoked after an `aws ecs update-service` step: read the task-def revision output.
   - If invoked manually with `deployed_resources` input: use that directly.
3. **Inject commit SHA as tag** (the magic step):
   - For Terraform: set TF variable `optimis_commit_sha=${GITHUB_SHA}` before apply; customer's Terraform must have a `commit_sha` variable wired into `default_tags` or resource tag blocks (we provide a Terraform module that does this).
   - For ECS direct: add `--tags key=optimis:commit_sha,value=${GITHUB_SHA}` to the update-service call.
   - For Lambda: `aws lambda tag-resource --tags optimis:commit_sha=${GITHUB_SHA}`.
4. **POST deploy manifest** to `POST /v1/ingest/deploy`:

```json
{
  "commit_sha": "abc123",
  "pr_number": 847,
  "repo": "customer/app",
  "branch": "main",
  "deployed_at": "2026-04-20T14:32:00Z",
  "author": "alice",
  "message": "feat: add batch processor",
  "services_touched": ["api-service", "worker"],
  "iac_changes": [
    { "action": "create", "resource_type": "aws_rds_instance", "name": "api-db-replica", "estimated_monthly_usd": 340.00 },
    { "action": "modify", "resource_type": "aws_ecs_service", "name": "api-prod", "attribute": "desired_count", "from": 2, "to": 4, "estimated_monthly_usd": 180.00 }
  ],
  "deployed_resources": [
    { "type": "ecs_service", "id": "api-prod", "region": "us-east-1", "account": "123456789012" },
    { "type": "rds_instance", "id": "api-db-replica", "region": "us-east-1", "account": "123456789012" }
  ]
}
```

5. **Return** outputs: `deploy_id`, `bucket_a_estimate_usd`, `tags_applied` (bool).

#### `action.yml` additions

```yaml
inputs:
  mode:
    description: "preview (PR) or record (deploy)"
    required: true
  # ... existing inputs ...
  terraform_plan_json:
    description: "Path to terraform show -json output (record mode only)"
    required: false
  deployed_resources_json:
    description: "JSON array of deployed resources (manual override, record mode)"
    required: false
  inject_tags:
    description: "Inject optimis:commit_sha tag into IaC apply"
    required: false
    default: "true"

outputs:
  deploy_id:
    description: "Optimis deploy record ID"
  bucket_a_estimate_usd:
    description: "Estimated monthly cost delta from IaC changes"
```

#### Terraform helper module (distributed alongside the action)

`optimis-labs/terraform-optimis-tags` — drop-in Terraform module that wires `optimis:commit_sha` into `provider.default_tags`:

```hcl
module "optimis_tags" {
  source  = "optimis-labs/optimis-tags/aws"
  version = "~> 1.0"
  commit_sha = var.optimis_commit_sha   # populated by GH Action
  environment = "prod"
}

provider "aws" {
  default_tags {
    tags = module.optimis_tags.tags
  }
}
```

This is what makes Bucket A attribution automatic.

### 4.3 CUR ingestion pipeline

**Target format:** CUR 2.0 (AWS Data Exports) in Parquet with snake_case columns. This is AWS's current export product and matches the schema used below. Legacy CUR 1.0 (CSV.gz, slash-path columns) is supported as fallback for customers on older exports — see [acme-cur-audit.md](acme-cur-audit.md) for an example of handling the legacy format. AWS refreshes CUR 2.0 exports up to **once per day**, so ingestion cron is daily, not hourly.

**Location:** `api/app/services/cur_ingest.py` (new) + cron runner.

**Runner:** Vercel Cron Job on an hourly schedule hitting `POST /v1/ingest/cur/run` (internal API-key-protected endpoint), which iterates all `connected_aws_accounts` and pulls each.

**Steps per customer account:**

1. **Auth.** Assume the cross-account IAM role stored in `connected_aws_accounts.role_arn`. Session token cached per-hour.
2. **List new/updated Parquet files** in `s3://{customer_bucket}/{cur_prefix}/` since `connected_aws_accounts.last_ingest_cursor`. Restatement: also re-pull files modified in the last 72h.
3. **Read Parquet with DuckDB.** DuckDB natively reads S3 Parquet via `httpfs`. Query directly; do not load full file into memory:

```sql
-- Selected columns only; CUR has hundreds
SELECT
  line_item_usage_start_date::DATE AS date,
  DATE_TRUNC('hour', line_item_usage_start_date) AS hour,
  line_item_product_code AS service_code,
  line_item_resource_id AS resource_id,
  line_item_usage_type AS usage_type,
  line_item_unblended_cost AS cost_usd,
  line_item_usage_amount AS usage_qty,
  -- User tags come through as columns: resource_tags_user_<tagname>
  resource_tags_user_optimis_commit_sha AS commit_sha,
  resource_tags_user_optimis_service AS service_tag,
  -- Split cost allocation columns (ECS/EKS only)
  split_line_item_actual_usage AS split_actual_usage,
  split_line_item_split_cost AS split_cost_usd,
  split_line_item_resource_id AS split_resource_id  -- task ID
FROM read_parquet('s3://{bucket}/{prefix}/*.parquet')
WHERE line_item_usage_start_date >= '{cursor_date}'
  AND line_item_line_item_type IN ('Usage', 'SavingsPlanCoveredUsage', 'DiscountedUsage')
```

4. **Aggregate and upsert.** Two target tables:
   - `resource_costs` — one row per (account, region, resource_id, hour, usage_type). Fine-grained, used for attribution queries.
   - `cost_records` — existing table, rolled up to (service_id, date, resource_type). Used for dashboard overviews.

Upsert is idempotent on the natural key so CUR restatement works: re-running the same hour overwrites with the newer value.

5. **Advance cursor.** `last_ingest_cursor` = latest `line_item_usage_start_date` seen in the run.

6. **Trigger attribution engine** for the window just ingested (see 4.4).

**Implementation details:**
- Use `duckdb` Python package. Install in Vercel build. Configure `httpfs` with AWS credentials from the assumed role.
- For large customers (>100GB/mo CUR): switch to incremental partitioned ingestion. Out of v1 scope.
- Restatement window: re-ingest last 72h on every run. Cheap because of hourly deltas.

### 4.4 Attribution engine

**Location:** `api/app/services/attribution.py` (new).

Runs after each CUR ingestion. Inputs: `resource_costs` rows, `deploys` records, `services` config. Outputs: `commit_attributions` rows with `method` and `confidence`.

**Algorithm (pseudocode):**

```python
def attribute_window(account_id: str, window_start: datetime, window_end: datetime):
    """
    For each (resource, hour) in window, produce 0..N attribution rows.
    """
    for (resource_id, hour), cost_rows in group_resource_cost(account_id, window_start, window_end):
        total_cost = sum(r.cost_usd for r in cost_rows)
        prior_cost = baseline_for(resource_id, hour)  # rolling 14-day median at same hour-of-week
        delta = total_cost - prior_cost

        if abs(delta) < MIN_DELTA_USD:
            continue  # noise floor, skip

        # Path 1: Split Cost Allocation Data with commit SHA tag (best case)
        if any(r.commit_sha for r in cost_rows):
            for r in cost_rows:
                if r.commit_sha and r.split_cost_usd is not None:
                    write_attribution(
                        commit_sha=r.commit_sha,
                        resource_id=resource_id,
                        hour=hour,
                        cost_delta_usd=r.split_cost_usd - baseline_share(r),
                        method="split_cost_allocation",
                        confidence="HIGH",
                    )
            continue

        # Path 2: Bucket A — IaC-declared resource creation/modification
        iac_deploys = find_deploys_affecting_resource(resource_id, window=(hour - 24h, hour))
        if iac_deploys and resource_was_created_in_window(resource_id, window=(hour - 24h, hour)):
            creator = earliest(iac_deploys)
            write_attribution(
                commit_sha=creator.commit_sha,
                resource_id=resource_id,
                hour=hour,
                cost_delta_usd=total_cost,  # entire cost attributable while new
                method="iac_create",
                confidence="HIGH",
            )
            continue

        # Path 3: Bucket B — usage drift with deploy records
        deploys_in_window = find_deploys_to_resource(resource_id, window=(hour - 3h, hour))
        if len(deploys_in_window) == 0:
            # Bucket C — organic
            write_attribution(
                commit_sha=None,
                resource_id=resource_id,
                hour=hour,
                cost_delta_usd=delta,
                method="organic",
                confidence="N/A",
                bucket="organic",
            )
        elif len(deploys_in_window) == 1:
            write_attribution(
                commit_sha=deploys_in_window[0].commit_sha,
                resource_id=resource_id,
                hour=hour,
                cost_delta_usd=delta,
                method="deploy_window_single",
                confidence="MEDIUM",
            )
        else:
            # Multiple deploys in the same hour — surface ALL as plausible
            for d in deploys_in_window:
                write_attribution(
                    commit_sha=d.commit_sha,
                    resource_id=resource_id,
                    hour=hour,
                    cost_delta_usd=delta / len(deploys_in_window),  # naive even split for totals
                    method="deploy_window_multiple",
                    confidence="LOW",
                    plausible_candidates=[d2.commit_sha for d2 in deploys_in_window],
                    bucket="ambiguous",
                )
```

**Key behaviors:**
- **Multiple commits in the same hour:** surface all of them as plausible, even-split the dollar number, tag as `LOW` confidence, set `bucket=ambiguous`. UI shows them as a group, not a ranking.
- **Baseline:** rolling 14-day median at the same hour-of-week (subtracts weekly seasonality).
- **Autoscaling noise mitigation:** if `resource_costs` grew because task count grew (traffic), and per-task-hour cost is flat, attribute to `organic` not the commit on the task. Detectable via Split Cost Allocation Data's `split_actual_usage` vs. task count.
- **Idempotency:** attributions are rewritten for the window on each run. Delete-then-insert by `(resource_id, hour)`.

### 4.5 Data model — new tables

In addition to existing `services`, `commits`, `service_changes`, `cost_records`, `pr_estimates`:

#### `connected_aws_accounts`
One row per customer AWS account connected to Optimis.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| org_id | UUID FK→organizations | |
| aws_account_id | TEXT | 12-digit |
| role_arn | TEXT | cross-account IAM role for S3 access |
| cur_bucket | TEXT | customer's S3 bucket with CUR |
| cur_prefix | TEXT | prefix within bucket |
| regions | JSONB | active regions |
| split_cost_allocation_enabled | BOOLEAN | |
| last_ingest_cursor | TIMESTAMPTZ | watermark |
| last_ingest_at | TIMESTAMPTZ | |
| status | TEXT | `active` `connecting` `error` |
| created_at | TIMESTAMPTZ | |

#### `deploys`
One row per deploy record POSTed by the GitHub Action.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| org_id | UUID FK→organizations | |
| commit_sha | TEXT FK→commits | |
| repo | TEXT | |
| branch | TEXT | |
| pr_number | INT | nullable |
| deployed_at | TIMESTAMPTZ | from GH Action |
| services_touched | JSONB | array of service IDs |
| iac_changes | JSONB | array of `{action, resource_type, name, attr, from, to, estimated_monthly_usd}` |
| deployed_resources | JSONB | array of `{type, id, region, account}` |
| bucket_a_estimate_usd | NUMERIC(12,2) | sum of iac_changes estimates |
| tags_applied | BOOLEAN | did we inject optimis:commit_sha? |
| created_at | TIMESTAMPTZ | |

Index: `(org_id, deployed_at DESC)`, `(commit_sha)`, GIN on `deployed_resources`.

#### `resource_costs`
Fine-grained cost rows from CUR. Partitioned by month.

| Column | Type | Notes |
|---|---|---|
| account_id | TEXT | AWS account |
| region | TEXT | |
| resource_id | TEXT | ARN or resource name |
| hour | TIMESTAMPTZ | hourly bucket |
| service_code | TEXT | AmazonEC2, AmazonRDS, etc. |
| usage_type | TEXT | |
| cost_usd | NUMERIC(14,6) | |
| usage_qty | NUMERIC(18,6) | |
| commit_sha | TEXT | from `optimis:commit_sha` tag, nullable |
| service_tag | TEXT | from `optimis:service` tag, nullable |
| split_cost_usd | NUMERIC(14,6) | Split Cost Allocation, nullable |
| split_resource_id | TEXT | task ID for ECS/EKS, nullable |
| PRIMARY KEY | (account_id, region, resource_id, hour, usage_type) | |

#### `commit_attributions`
Output of the attribution engine.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| org_id | UUID FK→organizations | |
| commit_sha | TEXT FK→commits | nullable (organic) |
| resource_id | TEXT | |
| hour | TIMESTAMPTZ | |
| cost_delta_usd | NUMERIC(14,6) | can be negative |
| method | TEXT | `split_cost_allocation` `iac_create` `deploy_window_single` `deploy_window_multiple` `organic` |
| confidence | TEXT | `HIGH` `MEDIUM` `LOW` `N/A` |
| bucket | TEXT | `A` `B` `C` `ambiguous` |
| plausible_candidates | JSONB | array of commit_shas when ambiguous |
| created_at | TIMESTAMPTZ | |

Index: `(org_id, hour DESC)`, `(commit_sha)`, `(resource_id, hour)`.

#### Existing table additions
- `commits`: add `deployed_at` (first-deploy timestamp), `author_email`.
- `services`: unchanged (existing `repo_paths`, `aws_tags` sufficient).

### 4.6 API endpoints — new

Add to existing `api/app/routes/`:

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/ingest/deploy` | Receive deploy manifest from GitHub Action |
| POST | `/v1/ingest/cur/run` | Internal: trigger CUR ingestion (cron) |
| GET | `/v1/aws-accounts` | List connected AWS accounts |
| POST | `/v1/aws-accounts` | Connect new AWS account (role ARN, bucket) |
| POST | `/v1/aws-accounts/{id}/test` | Verify IAM role + S3 access |
| GET | `/v1/attributions?from=&to=&min_confidence=` | Ranked commit attributions for window |
| GET | `/v1/attributions/{commit_sha}` | Full detail for a commit |
| GET | `/v1/spend-summary?range=7d` | Top-level: total, delta, top commits, organic |

All org-scoped via existing JWT auth. `POST /v1/ingest/deploy` and `POST /v1/ingest/cur/run` use API-key auth (existing pattern).

### 4.7 Dashboard views — new

Extend existing Next.js dashboard:

**`/dashboard/spend`** — weekly spike view (the money shot):
- Hero banner: "This week: $47.2k (▲ $8.1k w/w)"
- Ranked commit table — columns: commit, PR, author, delta USD, confidence, method
- "Organic growth" row separate from commits
- Filter by service, by confidence, by time window
- Click commit → detail page

**`/dashboard/commits/[sha]`** — commit attribution detail:
- Commit metadata (author, PR, diff link)
- Services touched, resources affected
- Cost timeline before/after deploy with marker
- Method explanation: "Attributed via Split Cost Allocation Data, tagged with `optimis:commit_sha=abc123` on 4 ECS tasks."
- If ambiguous: list of co-deployed commits

**`/dashboard/aws-accounts`** — account connection UI:
- Onboarding: CloudFormation one-click stack link (we publish the template)
- Shows ingest status, last CUR file ingested, split cost allocation state

Slack digest: weekly summary posted to customer-configured channel. Top 5 commits by attributed delta, organic percentage, confidence distribution.

---

## 5. Build order (8 milestones)

Sequential. Each ends with a verifiable check.

### M1. Schema + migrations (0.5 day)
- Alembic migration for `connected_aws_accounts`, `deploys`, `resource_costs` (monthly partitioning), `commit_attributions`
- Update `commits` with new columns
- SQLAlchemy models + Pydantic schemas
- **Verify:** `alembic upgrade head` clean; `pytest api/tests/test_schema.py`

### M2. Deploy manifest endpoint + GitHub Action record mode (1 day)
- `POST /v1/ingest/deploy` — validates payload, upserts `deploys`, creates `commits` row if new, updates `service_changes`
- Extend `action/` to support `mode: record`:
  - Parse `.optimis.yml`
  - If `terraform_plan_json` input: parse plan, extract IaC changes
  - Build payload and POST
- Ship `optimis-labs/terraform-optimis-tags` Terraform module
- **Verify:** in a test repo, trigger the action with a fake Terraform plan; see `deploys` row appear in Supabase

### M3. AWS account connection + IAM role verification (1 day)
- CloudFormation template (`aws/optimis-connection.cfn.yml`) that creates cross-account role with `s3:GetObject` on customer's CUR bucket + `cur:*` describe rights
- `POST /v1/aws-accounts` + `POST /v1/aws-accounts/{id}/test` — assumes role, lists a CUR Parquet file, returns green/red
- Dashboard onboarding page with one-click stack link
- **Verify:** manually create an AWS account, run CloudFormation, connect via UI, see green status

### M4. CUR ingestion pipeline (1.5 days)
- `api/app/services/cur_ingest.py` — DuckDB + httpfs, the SQL from §4.3
- Vercel cron hitting `POST /v1/ingest/cur/run` hourly
- Write to `resource_costs` + `cost_records`
- Handle restatement (re-ingest last 72h)
- **Verify:** point at a real (small) AWS account with CUR enabled; run once; see `resource_costs` rows in Supabase; re-run and confirm idempotency

### M5. Attribution engine (1.5 days)
- `api/app/services/attribution.py` — algorithm from §4.4
- Runs after successful ingestion for affected window
- Produces `commit_attributions` rows
- Unit tests covering: Path 1 (split cost), Path 2 (iac create), Path 3 single deploy, Path 3 multiple deploys, organic, restatement idempotency
- **Verify:** seed `resource_costs` + `deploys` fixtures covering all paths; run engine; check expected `commit_attributions` output

### M6. Attribution API + dashboard views (1 day)
- `GET /v1/attributions`, `GET /v1/attributions/{sha}`, `GET /v1/spend-summary`
- `/dashboard/spend` page with ranked commit table
- `/dashboard/commits/[sha]` detail page
- **Verify:** with real ingested data, see commits ranked by delta in dashboard; click through to detail

### M7. End-to-end test deploy (1 day)
- Deploy Dify (`langgenius/dify`) on ECS Fargate + RDS + S3 via Terraform in a fresh AWS account
- Wire the Terraform with `optimis-tags` module
- Add GitHub Action in record mode
- Make 3 commits over 2-3 days (one infra change, one code change, one mixed)
- Wait for CUR to flow
- **Verify:** dashboard shows 3 commits with appropriate methods and confidence; Bucket A commit has HIGH confidence and matches Terraform plan estimate; organic bucket is non-empty and reasonable

### M8. Slack digest + polish (0.5 day)
- Weekly digest webhook
- Confidence tooltip explanations in UI
- Error states for unconnected accounts
- **Verify:** trigger digest manually, see it land in test Slack channel

**Total: ~8 working days.**

---

## 6. End-to-end test plan

Test target: **Dify deployed on AWS**, because (a) it's a recognizable public OSS project, (b) ECS+RDS+S3 exercises the full CUR + Split Cost Allocation path, (c) tear-down is clean.

### Test environment setup
1. Fresh AWS account under existing org (isolate spend)
2. Enable CUR with hourly granularity, Parquet format, delivered to `s3://optimis-test-cur/`
3. Enable **Split Cost Allocation Data** in Billing console for ECS
4. Activate Cost Allocation Tags: `optimis:commit_sha`, `optimis:service`, `optimis:created_by_commit`, `optimis:last_modified_by_commit` (these are forward-only — activation happens before deploys)
5. Terraform repo (new `optimis-labs/dify-aws-testbed`) with:
   - VPC, ECS Fargate cluster, RDS Postgres, S3 bucket, ALB
   - `optimis-tags` module wired into `default_tags`
   - `.optimis.yml` mapping services
   - GitHub Actions workflow using `optimis-labs/record-deploy@v1 mode: record`

### Scripted test sequence
Each step waits for CUR to catch up (~2 hours in practice, up to 24h worst case).

**Test 1 — Bucket A: infra creation**
- Commit adds an SQS queue to Terraform
- Push to main, GH Action runs terraform apply, tags inject
- Wait for CUR
- **Expect:** commit_attribution row for the new SQS resource, method=`iac_create`, confidence=HIGH, cost matches predicted delta within 15%

**Test 2 — Bucket B: code change with SHA tag**
- Commit changes Dify's worker image to a new build tag
- ECS service rolls — new tasks have `optimis:commit_sha=<new_sha>` tag
- Wait for CUR + Split Cost Allocation Data
- **Expect:** commit_attribution rows via method=`split_cost_allocation`, confidence=HIGH, cost allocated correctly between the pre-deploy SHA and post-deploy SHA during the rollout hour

**Test 3 — Bucket B: multiple commits same hour**
- Push two commits within 10 min → both deploy in same hour
- **Expect:** two commit_attribution rows, method=`deploy_window_multiple`, confidence=LOW, `plausible_candidates` contains both SHAs

**Test 4 — Bucket C: organic growth**
- No deploys; simulate traffic spike using `hey` or k6 against Dify endpoint
- **Expect:** organic attribution row, method=`organic`, no commit_sha

**Test 5 — CUR restatement**
- After AWS restates a day (common for recent usage), re-ingest
- **Expect:** `resource_costs` values updated; `commit_attributions` for affected window recomputed; no duplicate rows

### Acceptance criteria
- All 5 tests pass
- Dashboard shows attributions within 3h of deploy (constrained by CUR lag)
- Zero false-positive commit attributions in Bucket C cases
- Confidence methodology is visible in UI on every row
- Tear-down via `terraform destroy` + CloudFormation delete is clean

---

## 7. Deferred / explicitly not in v1

- **Dual-track / live CloudWatch estimation** — explored and dropped. Estimated numbers that later reconcile erode the "method + confidence" moat. Showroom demo + CUR-backed data is sufficient. Revisit only if a real customer asks.
- **Decorator SDK for code-level cost labeling** — useful as a nicer `.optimis.yml` alternative but doesn't replace the attribution engine. v2+. Integrate with OpenTelemetry when we go there, not a new SDK.
- **PR-time cost estimator (Bucket A preview)** — existing `action/` code stays, low investment. Not the wedge.
- **Non-AWS clouds** — AWS-first per ADR-003.
- **Non-Terraform IaC** — CDK and Pulumi later. CloudFormation via plan parse later.
- **Real-time / websocket updates** — impossible, CUR is batch.
- **Team/tenant chargeback views** — crowded market, skip.
- **GitLab CI, CircleCI, Jenkins** — GitHub Actions only in v1.
- **EKS, ECS-on-EC2, Lambda attribution** — ECS Fargate only in v1. EKS later (same API as ECS, different customer setup). Lambda never gets Split Cost Allocation support; best case is version-level aggregation, deferred to v1.1+.
- **Multi-account / AWS Organizations billing consolidation** — one account per org in v1. Hand-wavy design in §8 risks row is deferred to Sprint 3+.
- **Resource decommissioning semantics** — when a tagged resource is destroyed, what happens to its historical attribution? Ignore until a real customer surfaces the edge case.
- **Baseline <14d edge handling** — if resource has <14d of history, Sprint 1 falls back to window-median. Proper seasonal baseline for young resources is deferred.

---

## 8. Open risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Customer doesn't enable Split Cost Allocation Data | Bucket B degrades to `deploy_window` (medium confidence) | Onboarding wizard enables it. Document degradation path. |
| Customer uses non-IaC deploys (console clicks) | Bucket A can't detect; changes look organic | Document as limitation. Future: CloudTrail ingestion to detect console changes. |
| CUR restatement causes attribution churn | Dashboard numbers change retroactively | UI shows "last updated" timestamp. Never alert on under-72h-old numbers. |
| Multi-account / Organizations billing | Single CUR covers multiple accounts | `connected_aws_accounts` supports one CUR per org; accounts discovered from CUR rows. |
| Customer's tag policy strips our tags | No SHA attribution | Detect during account connection test. Fail loudly. |
| DuckDB on Vercel memory limits | Large CUR files OOM | Stream Parquet in chunks. Fallback to Lambda-based ingestor if Vercel can't handle. |
| Cost of ingestion itself (Vercel function time, Supabase egress) | Our own COGS | Keep `resource_costs` lean (drop columns we don't need). Partition by month. Prune >180d. |
| CloudFormation IAM role template is wrong | Onboarding breaks | Dry-run in M3 against real account. Publish versioned template. |

---

## 9. Dependencies and prerequisites

**Existing code / state to reuse:**
- `api/app/routes/ingest.py` — extend, don't replace
- `api/app/routes/commits.py` — already has Commit CRUD
- `api/app/services/estimation.py` — keep for PR-preview mode
- `action/` TypeScript scaffold — extend for record mode
- `web/src/app/dashboard/` — add new pages, reuse layout

**External accounts needed:**
- Dedicated AWS account for testbed (M7) — estimate $50–100/mo during testing
- GitHub org for `optimis-labs/terraform-optimis-tags` (exists)
- Slack workspace for digest testing (use existing Optimis workspace)

**Secrets to provision:**
- `AWS_TESTBED_ACCESS_KEY_ID` / `AWS_TESTBED_SECRET_ACCESS_KEY` — in Vercel env for cron ingestion, or move to STS AssumeRole which is preferred
- `OPTIMIS_INGEST_API_KEY` — internal API key for cron → API calls

**Packages to add:**
- Python: `duckdb`, `boto3` (already in)
- TypeScript (action): `@hashicorp/terraform-plan-json` or custom parser

---

## 10. Execution notes for the future session picking this up

- Start from §5 (Build order). Each milestone is a day or less.
- The existing `mvp-build-plan.md` is about the demo on seed data. This plan layers on top — don't rip out seed support, just add the real path.
- Don't touch the existing `action/` preview mode. Add record mode alongside.
- If a milestone reveals that the design is wrong, update this doc first, then code. This is source of truth.
- If AWS Split Cost Allocation Data doesn't work as documented in testing, fall back to pure time-window attribution and downgrade all Bucket B confidence by one level. Don't pretend.
- Every attribution row must carry `method` and `confidence`. Never show a number without them. That's the moat.

---

## Appendix A — Required AWS Cost Allocation Tags

These must be activated in the customer's Billing console before they'll appear in CUR. Activation is forward-only (no backfill). Onboarding wizard reminds the user:

- `optimis:commit_sha`
- `optimis:service`
- `optimis:created_by_commit`
- `optimis:last_modified_by_commit`
- `optimis:environment`

## Appendix B — Related decisions (ADRs)

- `docs/decisions/001-service-level-tagging.md` — services are the atom, not functions. This plan respects that; decorators deferred.
- `docs/decisions/002-attribution-first.md` — attribution is the foundation. This plan builds it.
- `docs/decisions/003-aws-first.md` — AWS only in v1. Honored.

## Appendix C — What no one else does (our moat, for reference)

From prior-art research across CloudZero, Vantage, Kubecost, Infracost, AWS Cost Categories, Apptio Cloudability, Finout, Datadog CCM:
- None attribute realized AWS cost to specific git commits when multiple commits hit the same resource
- None publish uncertainty / confidence intervals on attributions
- "Cost per deploy" in existing FinOps tools means CI pipeline cost, not application cost attributed to the deploying commit — different problem

Optimis's differentiation is the combination: **commit-SHA-tagged workloads + AWS Split Cost Allocation Data + time-windowed step attribution + published confidence**. Each piece exists individually; no one has composed them for commit-level attribution.
