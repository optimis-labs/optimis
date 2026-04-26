# Sprint 3 backlog — production-readiness gaps

Captured 2026-04-26 during pre-ship audit. These are the gaps between
"shippable demo" and "self-serve product." Bucket A attribution is genuinely
working in prod (HIGH-confidence rows on real commits). The blockers below
are about onboarding a *second* customer, not about the engine.

## P0 — blocks second-customer onboarding

### Hardcoded IAM creds in CUR ingester
- **Where:** `api/app/config.py:14-16`, `api/app/services/cur_ingest.py:60-66`
- **What:** A single `OPTIMIS_ACME_AWS_ACCESS_KEY_ID/SECRET` env pair authenticates DuckDB to S3. Schema already has `connected_aws_accounts.role_arn` for cross-account assume-role; ingester ignores it.
- **Fix:** Per-account `sts:AssumeRole` → use temporary credentials in DuckDB's `CREATE SECRET`. Cache credentials per account for ≤55min.
- **Estimate:** ~1 day including testing with a second AWS account.

### Onboarding flow does not exist
- **What:** No UI/API for a customer to add their AWS account, configure CUR bucket/prefix, or grant cross-account access.
- **Fix:** CloudFormation stack template + `/v1/aws/connect` endpoint that takes external_id + role_arn and verifies access. Sprint-2 plan in `sprint-2-onboarding.md` already drafted.
- **Estimate:** 3-5 days.

### Hardcoded CUR 1.0 path
- **Where:** `api/app/services/cur_ingest.py:128` — `s3://{bucket}/cur/acme-cur/**/*.csv.gz`
- **What:** Legacy CSV fallback hardcodes `acme-cur` in the prefix.
- **Fix:** Read `cur_prefix` from `connected_aws_accounts` for CSV path too.
- **Estimate:** 30 min.

## P1 — frontend correctness

### Web rewrite to match real ingestion shape ✅ DONE (2026-04-26)
- Wholesale dashboard rebuild against `commit_attributions`, `resource_costs`, `deploys` real shapes
- Top nav with repo switcher + AWS status badge (sidebar removed)
- Hero panel surfaces "this commit cost $X" wedge directly
- Commit detail page groups by service (Your Services / Untagged AWS) with per-resource drilldown
- Cur ingest inference covers historical untagged rows (~69% tagged retroactively)
- Adaptive currency formatting (auto-decimals based on magnitude)

## P2 — quality + completeness

### Bucket B coverage
- **What:** Single-task Fargate doesn't generate split-allocation rows. Demo needs ≥2 ECS services or one service with ≥2 task replicas to exercise the Bucket B path.
- **Fix:** Sprint 3 acme-demo expansion (separate task — see this sprint's parallel work).

### Stale seed commits in prod ✅ DONE (2026-04-26)
- Wiped 50 seed commits + 13.5k seed cost_records + 25 stale service_changes + 43 seed services + 2 stale connected_repos rows.
- DB now contains only acme-demo real data.

### Repo uniqueness — DB-level constraint ✅ DONE (migration 005)
- `UNIQUE(github_full_name)` constraint applied via alembic migration 005 + application guard in `repos.py`.

## P3 — operational

### Vercel cron 500 ✅ DONE (2026-04-26)
- Fixed by `cur_ingest.py` setting DuckDB extension dir to `/tmp`. Verified live: cron at 0800 UTC + manual triggers return 200 with row counts.

### Engine false-positive Bucket A ✅ DONE (2026-04-26)
- Engine no longer claims `iac_create` when a resource has prior billing history. Re-attribution against acme-demo turned all prior false-positive Bucket A rows into honest `organic` (Bucket C) — correctly identifying load-test-driven cost as drift, not infra creation.

### Deploy manifest had every resource as 'create' ✅ DONE (2026-04-26)
- `acme-demo/scripts/record_deploy.py` now uses CFN `describe_stack_events` to classify each deploy's resources as create / update / delete based on most-recent terminal status in the deploy window. Truthful per-deploy delta.

### Resource lifecycle / destroy detection ✅ DONE (2026-04-26)
- `/attributions/{sha}` returns per-resource `last_billed_hour` from CUR + `destroyed_resources` from CFN delete events.
- Frontend shows "destroyed · last seen <date>" badges + a dedicated panel for resources explicitly destroyed by a commit.

### Commit lineage (git-blame-based design ownership) ✅ DONE (2026-04-26)
- New `resource_lineage` table maps each resource_id to the commit that introduced its CDK design + the last-modifier.
- `record_deploy.py` computes lineage at deploy time via `git log -L` + `git blame` and ships it in the deploy manifest.
- `/v1/ingest/deploy` accepts and upserts the `resource_lineage` array.
- Frontend shows clickable "design from <sha>" line on every resource in the commit detail page.
- Backfill applied: 150 rows for current acme-demo resources.
