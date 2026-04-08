# Acme CUR Ingestion Status

This note captures the current reality of the Optimis demo pipeline after inspecting the local `acme-demo` AWS app, the downloaded AWS CUR files, and the current Optimis backend/frontend.

## Current Reality

Optimis has a real dashboard/API shell and a seeded demo data model, but it does not yet have a real end-to-end AWS billing ingestion path.

Today:
- the dashboard reads `cost_records` already stored in the backend
- the backend exposes a thin `/ingest` endpoint that accepts normalized cost rows
- there is no CUR parser or automated `AWS CUR -> service_id -> cost_records` pipeline in the repo
- commit/service mapping exists conceptually through `repo_paths`, but real AWS cost attribution is not yet wired to that same service layer

## What Was Verified

### 1. The downloaded CUR files are real AWS billing artifacts

The files in `~/Downloads/` are legitimate CUR outputs for the April 2026 billing window.

Observed from the sampled report:
- positive usage exists
- credits almost exactly offset that usage, producing near-zero net cost
- the sampled CUR does not contain usable `resourceTags/user:service` values

This means the report is not empty, but it is not yet service-attributable in a way Optimis can consume directly.

### 2. `acme-demo` already defines the intended service boundaries

The `acme-demo` repo is the AWS demo app and is the correct place to define AWS-side ownership.

Documented service boundaries:
- `lambdas/products/` -> `product-catalog`
- `lambdas/orders/` -> `order-service`
- `lambdas/inventory/` -> `inventory-service`

The repo documentation also already defines the intended CUR tag vocabulary:
- `costcast:service = product-catalog`
- `costcast:service = order-service`
- `costcast:service = inventory-service`

### 3. `acme-demo` does not currently apply those AWS tags in CDK

The stack in `acme-demo/stacks/acme_store.py` sets `SERVICE_NAME` environment variables on Lambdas, but that is not an AWS billing tag.

No actual CDK resource tagging calls were found for the intended `costcast:service` tags.

## Correct Mental Model

There are two separate pipelines that must meet at the same internal service registry.

### Billing pipeline

`AWS resources -> CUR rows -> tag/resource mapping -> normalized cost_records`

Purpose:
- provide real billing truth
- aggregate daily service cost
- break spend down by AWS resource type

### Code-change pipeline

`GitHub/CI diff -> repo path mapping -> service_changes/commits`

Purpose:
- determine which service a commit or PR touched
- estimate deltas before merge
- later correlate actual cost changes with those service-touching commits

### The join

Both pipelines must resolve to the same internal `service_id`.

For example:
- AWS side: `costcast:service = product-catalog` -> `service_id = product-catalog`
- Code side: files under `lambdas/products/` -> `service_id = product-catalog`

That shared service identity is the bridge between AWS billing and git history.

## Recommended Immediate Path

### Target state

The real version should be:
1. apply actual AWS resource tags in `acme-demo`
2. activate those tags as AWS cost allocation tags
3. wait for fresh CUR data
4. ingest the tagged CUR into Optimis

### Immediate demo path

Because fresh CUR tagging has AWS billing latency, the near-term demo should:
1. reuse the service contract already implied by `acme-demo`
2. manually transform the downloaded CUR according to that contract
3. map transformed rows into Optimis `cost_records`
4. let the frontend render real backend data from those ingested rows

This keeps the demo aligned with the intended architecture while avoiding a 24-48 hour wait on CUR refresh.

## V1 Contract Shape

The Acme service contract should be treated as:

```json
[
  {
    "service_id": "product-catalog",
    "display_name": "Product Catalog",
    "aws_tags": { "costcast:service": "product-catalog" },
    "repo_paths": ["lambdas/products/"]
  },
  {
    "service_id": "order-service",
    "display_name": "Order Service",
    "aws_tags": { "costcast:service": "order-service" },
    "repo_paths": ["lambdas/orders/"]
  },
  {
    "service_id": "inventory-service",
    "display_name": "Inventory Service",
    "aws_tags": { "costcast:service": "inventory-service" },
    "repo_paths": ["lambdas/inventory/"]
  }
]
```

Notes:
- `service_id` is Optimis's internal identifier
- `aws_tags` is the expected AWS ownership signal for CUR mapping
- `repo_paths` is how commits are mapped to services

## Shared Resource Caveat

Simple service tags only solve direct ownership.

Shared resources like:
- RDS
- API Gateway
- shared bucket/networking/secrets

do not automatically decompose perfectly by service unless they are either:
- separately tagged with more specific ownership, or
- allocated by a follow-up rule

For the near-term Acme demo, it is acceptable to:
- attribute clearly owned costs directly
- bucket ambiguous shared costs into a temporary shared category or a documented manual split

## Sequencing Decision

The next layers to build should be:

1. formalize the Acme service contract
2. manually transform the current CUR according to that contract
3. ingest normalized rows into Optimis
4. render true backend cost data in the dashboard
5. in parallel, add real AWS CDK tags in `acme-demo` for the future non-manual path

Commit attribution polish should come after real service-cost ingestion is anchored.

---

## Plan (2026-04-08, paused mid-plan)

After downloading the real CUR (`~/Downloads/acme-cur-00001.csv.gz`) and inspecting it, three things were confirmed:

- The CUR has **no `lineItem/ResourceId` column at all**
- The CUR has **no `resourceTags/user:*` columns at all** (not just empty — absent)
- 100% of the 547 rows are `AmazonS3`, and `Credit` rows offset `Usage` rows so net cost is ~$0

So there is nothing AWS-side to map from. To unblock a demo without waiting 24-48h for re-tagged CUR data, we will manually create the missing columns ourselves on a one-time pre-processing pass. The ingester itself will be production-shaped: it assumes a properly tagged CUR and contains zero inference logic. When `acme-demo` is later re-tagged in CDK and a fresh CUR is pulled, the same ingester runs unchanged.

Full implementation plan: `/Users/carlfakhir/.claude/plans/playful-rolling-marble.md`.

### Approach

1. **Branch:** `feat/cur-ingestion` from `main`. Not yet created.
2. **Snapshot-then-wipe safety net.** The Supabase project is shared between local and prod — `git checkout` does not isolate data. Before any wipe, dump every relevant table (`services`, `cost_records`, `commits`, `service_changes`, `pr_estimates`) to gitignored JSON files at `api/data/snapshots/<UTC-timestamp>/`. A `restore.py` script can roll back in seconds.
3. **Transformer (`api/app/ingestion/transformer.py`).** Reads the raw CUR, writes a new file with two columns appended:
   - `lineItem/ResourceId` (synthetic ARN per service: `arn:aws:s3:::acme-{service_id}-bucket`)
   - `resourceTags/user:costcast:service` (assigned by `lineItem/UsageType` prefix)
   - Drops rows where `LineItemType=Credit`
   - Scrubs `bill/PayerAccountId` and `lineItem/UsageAccountId` → `000000000000`
   - Scrubs any value containing `acme-store-cur` → `acme-demo-bucket`
   - Logs unmatched UsageTypes and aborts if too many fall through to a default
4. **Tag rule** (by `lineItem/UsageType` prefix):

   | UsageType pattern | service_id |
   |---|---|
   | `TimedStorage-*` | `product-catalog` |
   | `Requests-Tier1`, `Requests-Tier2` | `order-service` |
   | `DataTransfer-*`, `*-Out-Bytes`, `*-In-Bytes` | `inventory-service` |

5. **Service contract (`api/data/cur/acme/service_contract.yaml`).** Codifies the 3 services from this doc, the `usage_type_rules`, and a `resource_type_map` from CUR `ProductCode` to the dashboard's resource buckets (`S3`, `EC2`, `RDS`, `Lambda`, `SQS`).
6. **Ingester (`api/app/ingestion/ingester.py`).** Pure function that streams a tagged CUR, aggregates by `(service_id, date, resource_type)`, returns a list of `CostRecordIn`. Reuses the existing schema at `api/app/routes/ingest.py`. The CLI entry point (`api/app/ingestion/cli.py`) upserts directly to `cost_records` via the Supabase client.
7. **CUR seeder (`api/seed/cur_seed.py`).** One-shot command that snapshots, wipes, inserts the 3 services, runs the ingester, updates `cost_baseline`, prints the snapshot path for rollback. Run via `uv run python -m seed.cur_seed`.
8. **Repo artifacts.**
   - `api/data/cur/acme/tagged/acme-cur-tagged-00001.csv.gz` — committed (scrubbed)
   - `api/data/cur/acme/raw/` — gitignored (holds the original `~/Downloads` copy)
   - `api/data/cur/acme/README.md` — provenance + regeneration command
   - Manifest is **not** committed
9. **Frontend changes:** none. The existing `ServiceCostSummary` / `ServiceCostDetail` contracts are preserved; `resource_type=S3` already has a color in the dashboard's color map.
10. **Schema changes:** none.
11. **New dependency:** `pyyaml` (via `api/pyproject.toml`).

### Open risks tracked but not solved by this plan

- The synthetic 3-way split is still a fabrication. Numbers will be sub-cent S3 usage. May need a `demo_multiplier` in the contract or wait for re-tagged real CUR.
- After running the CUR seeder, the dashboard's `/commits` and `/estimates` pages will be empty until a real commit ingestion pipeline is built.
- Wiping touches the live production dashboard immediately. Snapshot is the only safety net.

### Status

Plan finalized; implementation paused mid-plan. Resume by reading the marble plan file and creating the branch.
