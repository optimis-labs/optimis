# Frontend rebuild — pre-build findings (2026-04-26)

Audit done before rebuild. This file is the single source of truth for what's
actually in prod and what shape the rebuild designs against. Replaces ad-hoc
assumptions baked into the previous web/.

---

## Data state after wipe

| table | rows | notes |
|---|---|---|
| `commits` | 18 | All real `optimis-labs/acme-demo` commits |
| `deploys` | 6 | Real, span 04-25 → 04-26 |
| `commit_attributions` | 460 | 10 Bucket A (`iac_create`, HIGH), 450 Bucket C (`organic`, N/A). Bucket B = 0. |
| `services` | 0 | Wiped. Will fill when user connects a repo + deploys (no auto-bootstrap). |
| `service_changes` | 0 | Same — regenerable from deploy manifests. |
| `cost_records` | 0 | Same — regenerable rollup from `resource_costs`. |
| `resource_costs` | 990 | Real, from CUR. 187 rows have `commit_sha`, 69 have `service_tag`. 0 have `split_cost_usd`. |
| `connected_repos` | 1 | acme-demo only |
| `connected_aws_accounts` | 1 | acme account `160631388992` |

---

## What works end-to-end (real data, attributable)

- **Bucket A attribution.** 10 HIGH-confidence rows, method `iac_create`, on
  `acmestore-imagesbucket1e86afb2-8wipfxi6uyik` (S3) tied to commit
  `6c9c49d8c12bdbb4b7572531483c0490ae826495`. This is the wedge demo: "this
  commit created infrastructure that costs $X".
- **Lambda per-service tagging.** 22 product-catalog + 18 inventory-service +
  18 order-service rows in `resource_costs` carry both `service_tag` and
  `commit_sha`. Per-hour service cost timeline + commit attribution work
  natively.
- **S3 bucket cost tied to product-catalog** via `optimis:service` tag on
  `ImagesBucket`.
- **Deploy manifest path.** Each `deploys` row has full
  `services_touched` + `iac_changes` + `deployed_resources` JSON — the
  rebuild reads this for "what changed in this commit" without any guessing.
- **Org isolation by `org_id` FK.** Acme org is
  `4eb37292-a2d4-4b24-ad53-8e27adedd2e3`.

## What's known-broken / pending external data

- **ECS tag propagation.** CDK applies `optimis:*` tags to FargateService +
  TaskDefinition, but without `propagate_tags=PropagatedTagSource.SERVICE`
  the tags don't reach billing line items. Fixed locally in
  `acme-demo/stacks/acme_store.py` (uncommitted). Push + redeploy → 24-48h
  AWS lag → ECS rows in `resource_costs` will start carrying
  `service_tag`/`commit_sha`.
- **AWS Split Cost Allocation Data.** `split_line_item_split_cost` is NULL
  across all 1,912 CUR rows. AWS hasn't computed any split values yet
  because the prerequisite (tagged Fargate tasks) didn't exist. After CDK
  fix above + 24-48h, split data will start landing → Bucket B populates
  automatically (no Optimis code change needed).
- **CUR data lag.** CUR `max_hour` = 2026-04-26 06:00 UTC at probe time.
  AWS publishes CUR ~24h behind real time. Don't expect today's deploy to
  appear in our DB until tomorrow's cron ingest.

## What the previous frontend got wrong

Detailed per-page audit in conversation history. Top breaks:

- Service IDs assumed prefix pattern `demo::<org>::<owner>--<repo>::<service>`.
  Real IDs are plain slugs (`product-catalog`).
- Resource color map keyed by `EC2/RDS/Lambda/S3/SQS`; real `service_code`
  values are `AmazonEC2/AmazonRDS/AWSLambda/AmazonS3/...` → all renders
  fall back to gray.
- Repo-prefix-based service filtering on `/settings` only matches seed
  data; real schema uses `org_id` FK for isolation.
- `/costs` endpoint returns `team = "—"` always; frontend renders an empty
  team column.

## GitHub integration state

- Supabase OAuth login: ✅ wired, `public_repo` scope.
- GitHub App: ❌ does not exist. "Connect Repo" is a `connected_repos`
  insert + REST sync using the user's OAuth token.
- Webhooks: ❌ none. No push/PR/deploy event ingestion.
- `action/` (customer-facing GH Action): ✅ exists. Two modes:
  - `preview` — comments PR with cost impact estimate
  - `record` — POSTs deploy manifest to `/v1/ingest/deploy`
- Cron: 0800 UTC daily → `/cron/ingest-cur` → CUR pull + attribution run.

## Acme tagging schema reference

| Tag | Applied where | Static or per-deploy | Bucket relevance |
|---|---|---|---|
| `optimis:service` | Lambda fns, S3 ImagesBucket, ECS task def + service | Static | All buckets (service-level rollup) |
| `optimis:commit_sha` | ECS task def + service only | Per-deploy | Bucket B once propagated |
| `optimis:last_modified_by_commit` | ECS task def + service | Per-deploy | Diagnostic |
| `optimis:environment` | (stack-level via cdk.context) | Static | Filter dimension |

Service composition (read from `deploys.deployed_resources` JSON):

| Service | Resources |
|---|---|
| `product-catalog` | ProductsFn (Lambda) + ImagesBucket (S3) |
| `order-service` | OrdersFn (Lambda) |
| `inventory-service` | InventoryFn (Lambda) |
| `health-check` | HealthCheckService (ECS Fargate, 2 tasks, nginx) |
| `catalog-worker` | CatalogWorkerService (ECS Fargate, 2 tasks, py worker) |
| `inventory-reconciler` | InventoryReconcilerService (ECS Fargate, 2 tasks, py worker) |

Untagged shared infra (rolls to "Baseline"): VPC, RDS, API Gateway, Secrets
Manager, CloudWatch logs, CDK assets bucket.

---

## Frontend rebuild — design constraints

1. **Repo is the primary context.** URL-routed `/r/<owner>/<repo>` rather
   than a global filter switcher. Single-repo users never see a switcher.
2. **No "buckets" jargon in user-facing UI.** Buckets are internal taxonomy.
   User sees "infrastructure changes" / "usage drift" / "baseline" framing.
3. **No `services` registry dependency.** Read services dynamically from
   `service_changes.service_id` ∪ `resource_costs.service_tag` ∪
   `deploys.services_touched`.
4. **AWS-not-connected, repo-not-connected, no-data states must be
   first-class.** All three are valid product states; UI should guide user
   forward, not show empty grids.
5. **Keep:** Supabase auth (email + GitHub OAuth, scope `public_repo`),
   color tokens (primary `#22c55e`, dark base `#09090f`, etc.), Inter +
   JetBrains Mono fonts, dot-grid bg, scanlines overlay.
6. **Drop wholesale:** sidebar, all current page content, repo prefix
   logic, hardcoded resource color maps, "team" column.

---

## Open items

| Item | Status | Owner |
|---|---|---|
| acme-demo CDK push (`propagate_tags`) | uncommitted local edit | user to push |
| CUR ingest re-trigger | pending | user to OK or run manually |
| Frontend rebuild | starting now | claude |
