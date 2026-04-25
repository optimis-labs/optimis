# M7 — End-to-End Attribution Testbed (via acme-demo)

**Status:** in-flight. AWS console steps DONE (cost allocation tags activated 2026-04-25 19:00 UTC). Awaiting first successful tagged deploy + CUR delivery. Safe to hand off to a fresh AI session — no more human-in-loop AWS console work needed.
**Owner:** Carl (AWS console + IAM) + executing Claude session (verification queries, attribution debug)
**Prereq:** Honest-product-refactor shipped (April 2026). All Sprint 1 build done. Carl's personal AWS account `160631388992` connected with 581 Bucket-C-only rows. acme-demo CDK stack tagged + workflow updated to record deploys (committed in this session).
**Outcome:** the bucketing engine in `api/app/services/attribution.py` produces real Bucket A attribution rows (HIGH confidence, `iac_create` method) tied to real commits in `optimis-labs/acme-demo`, derived from real AWS CUR data with real `optimis:commit_sha` tags. First time the moat runs end-to-end on real data.

> **Why M7 before Sprint 2:** Sprint 2 ships customer onboarding. If we onboard a customer now, every row they see lands in Bucket C ("organic") because no one has wired tagging into their IaC. M7 proves the wiring works against acme-demo as the canary customer.

---

## 0. Decisions (locked)

1. **Testbed = `optimis-labs/acme-demo`.** It's already a real AWS workload (RDS + Lambda + API Gateway + S3 + VPC), already has a deploy workflow, already has a 4-commit "bad commit" catalog (N+1, hot loop, polling, uncompressed images) for exercising attribution. Carl's existing demo target. We just had to bolt on the tagging + deploy-record step.
2. **AWS account: Carl's existing `160631388992`** (no new account). Reuses the existing `connected_aws_accounts` row + CUR pipeline.
3. **CDK over Terraform.** acme-demo is CDK Python. The existing Optimis GitHub Action expects Terraform plan output, so it's not used here — instead `acme-demo/scripts/record_deploy.py` POSTs the deploy manifest directly via boto3 + urllib. Adding native CDK support to the Action is a Sprint 2.5 polish item.
4. **Connect acme-demo as a repo in the Optimis dashboard before W3.** The `/v1/ingest/deploy` endpoint resolves `org_id` by matching `body.repo` (= `optimis-labs/acme-demo`) against `connected_repos.github_full_name`. If acme-demo isn't connected, the deploy POST returns 404.
5. **No `optimis:created_by_commit` tracking.** CDK doesn't easily distinguish "first create" from "modify"; we always set `optimis:last_modified_by_commit` and rely on the engine's `resource_was_created_in_window` check to gate Bucket A correctly.
6. **Cost ceiling:** acme-demo is ~$15/mo (RDS db.t3.micro is the bulk; Lambda + API GW are essentially free; VPC interface endpoints add ~$7). Acceptable for the duration of M7. Can be torn down via `cdk destroy` after results captured.
7. **Don't add commits trailers.** Per global CLAUDE.md.

---

## 1. Pre-flight context

**The moat (verbatim from CLAUDE.md):** every attribution row carries `method` + `confidence`. M7 is the first run where those columns are populated by Bucket A (HIGH) on real data. Today they're 100% Bucket C ("organic", N/A confidence) on Carl's 581 rows because no resource has any `optimis:*` tag.

**What's already built that M7 leverages, no changes:**
- `api/app/services/attribution.py` — engine with Bucket A/B/C paths.
- `api/app/services/cur_ingest.py` — already pulls `commit_sha` and `service_tag` from `resource_tags`.
- `POST /v1/ingest/deploy` — accepts the manifest, writes to `deploys`, upserts `commits`, writes `service_changes`.
- `acme-demo/stacks/acme_store.py` — now applies `optimis:*` tags via `Tags.of(stack).add(...)` and per-service tags on the three functional Lambdas + the S3 image bucket.
- `acme-demo/.github/workflows/deploy.yml` — passes `${{ github.sha }}` into CDK context AND runs `scripts/record_deploy.py` after apply.
- `acme-demo/scripts/record_deploy.py` — enumerates the CFN stack via boto3, builds the DeployManifest payload, POSTs to Optimis API.

**What does NOT need to exist for M7 to pass:**
- ECS Fargate / Split Cost Allocation Data — acme-demo has no ECS, so Bucket B path 1 (`split_cost_allocation`) won't fire here. That's OK; M7 validates Bucket A via Lambda + RDS + API GW + S3 cost. Bucket B HIGH gets validated later when we ship an ECS workload (or we run it through a customer who has ECS).
- The `optimis-labs/optimis` GitHub Action — bypassed for CDK; record_deploy.py replicates the manifest POST.

---

## 2. Status snapshot (2026-04-25)

**Completed:**
- W1 (GitHub secrets): `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `OPTIMIS_API_KEY` all set on `optimis-labs/acme-demo`.
- W2 (Optimis dashboard repo connection): `connected_repos` row id=74 exists for `optimis-labs/acme-demo` under org `4eb37292-a2d4-4b24-ad53-8e27adedd2e3`.
- **Cost allocation tags activated** (Carl, 2026-04-25 19:00 UTC) for: `optimis:commit_sha`, `optimis:last_modified_by_commit`, `optimis:environment`, `optimis:service`. (Also `optimis:created_by_commit`, which the CDK doesn't currently emit but the activation is harmless.)
- CDK cleanup: dropped redundant `optimis:env` (was duplicate of `optimis:environment`).

**Stuck:**
- A previous `cdk deploy` is/was in `CREATE_IN_PROGRESS` state on the AcmeStore stack as of 2026-04-25 21:18 UTC. Our follow-up deploy bounced because CFN refuses concurrent updates. Either it finished by the time you read this and a re-trigger will succeed, or it failed and the stack is in a `ROLLBACK_*` state needing manual delete.

**Next step for any session picking this up:**
Skip ahead to W3 step 1 below — but FIRST check stack status:
```bash
# from a shell with AWS deploy creds (NOT optimis-cur-reader, which lacks CFN perms)
aws cloudformation describe-stacks --stack-name AcmeStore --region us-east-1 \
  --query 'Stacks[0].StackStatus' --output text
```
- `CREATE_COMPLETE` / `UPDATE_COMPLETE` → re-trigger workflow: `gh workflow run "Deploy Acme Store to AWS" --repo optimis-labs/acme-demo --ref main`
- `*_IN_PROGRESS` → wait, recheck in 10 min.
- `ROLLBACK_*` / `*_FAILED` → may need `aws cloudformation delete-stack --stack-name AcmeStore` + re-trigger. **Ask Carl before deleting.**

---

## 3. Workstreams

Strict serial. Use TaskCreate.

### W1 — Set up GitHub secrets on acme-demo repo (DONE)

**Goal:** `optimis-labs/acme-demo` has the secrets needed to deploy and record.

**Steps:**
1. On the GitHub UI for `optimis-labs/acme-demo` → Settings → Secrets and variables → Actions:
   - `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` — an IAM user in `160631388992` with permission to deploy this CDK stack. If acme-demo has been deployed before, these probably already exist. Verify.
   - `OPTIMIS_API_KEY` — the value of `API_KEY` from Vercel env vars (`73b6...`).
2. Confirm both secrets exist by triggering the workflow manually with `workflow_dispatch` and observing it doesn't fail at the credentials step.

**Verification:** workflow runs to at least the `cdk bootstrap` step without auth errors.

---

### W2 — Connect acme-demo in the Optimis dashboard (DONE)

**Goal:** `optimis-labs/acme-demo` exists as a row in `connected_repos` for Carl's org, so `/v1/ingest/deploy` can resolve org_id.

**Steps:**
1. Open `https://optimis-labs.vercel.app/repos`.
2. Click "Connect Repo" → pick `optimis-labs/acme-demo` from the GitHub dropdown.
3. Connection should succeed; the dashboard should redirect with `?repo=optimis-labs/acme-demo`.

**Verification:** Supabase Studio → `connected_repos` → has a row for `optimis-labs/acme-demo` with `org_id = 4eb37292-a2d4-4b24-ad53-8e27adedd2e3` (Carl's personal org).

---

### W3 — First tagged deploy of acme-demo

**Goal:** every resource in the CFN stack carries `optimis:commit_sha=<commit>`. Within ~24h, CUR rows for these resources have those tags present. Within an hour after the next CUR ingest, `attribution.py` writes `commit_attributions` rows with `method=iac_create`, `confidence=HIGH`.

**Steps:**

1. Carl pushes to `optimis-labs/acme-demo` `main` (the changes from this session — tagging + workflow + record_deploy.py — already amount to a deployable commit). The workflow runs:
   - `cdk bootstrap` (idempotent if already done).
   - `cdk deploy --context commit_sha=<sha>`.
   - `python scripts/record_deploy.py` POSTs the deploy manifest. Workflow logs show `→ 200 {deploy_id...}`.

2. Manual sanity check immediately after deploy:
   ```bash
   aws lambda list-tags --resource arn:aws:lambda:us-east-1:160631388992:function:AcmeStore-ProductsFn-XXX
   ```
   Should include `optimis:commit_sha`, `optimis:service=product-catalog`, `optimis:last_modified_by_commit`, `optimis:env=acme-demo`.

   ```bash
   aws rds list-tags-for-resource --resource-name arn:aws:rds:us-east-1:160631388992:db:acmestore-XXX
   ```
   Should include the stack-level tags (no service tag for RDS — it's shared infra).

3. **Cost allocation tags: ALREADY ACTIVATED 2026-04-25 19:00 UTC.** Skip this step. The active tags include the two critical ones for attribution (`optimis:commit_sha`, `optimis:service`).

4. **Wait for CUR.** AWS publishes new CUR Parquet multiple times daily; restatements happen for ~72h. Wait at least **6 hours**, ideally **24 hours**.

5. **Trigger ingestion + attribution from the optimis repo:**
   ```bash
   cd optimis/api && uv run python -c "
   from app.database import get_db
   from app.services import cur_ingest, attribution as a
   from datetime import datetime
   db = get_db()
   acct = db.table('connected_aws_accounts').select('*').limit(1).execute().data[0]
   s = cur_ingest.ingest(acct, db)
   ws = datetime.fromisoformat(s['window_start'].replace('Z', '+00:00'))
   we = datetime.fromisoformat(s['window_end'].replace('Z', '+00:00'))
   n = a.attribute_window(acct['aws_account_id'], ws, we, db=db, org_id=acct['org_id'])
   print(s, '— attributions:', n)
   "
   ```

**Verification:**
- Supabase: `commit_attributions` table has at least one row with the W3 commit SHA, `method='iac_create'`, `confidence='HIGH'`.
- Supabase: `resource_costs` rows for the new Lambda functions / RDS instance / S3 bucket carry `commit_sha=<W3 commit>` and (for the tagged ones) `service_tag` populated.
- Optimis dashboard `/dashboard/spend` (if shipped): the W3 commit appears with a non-zero attributed delta and HIGH confidence badge.

**If verification fails — debug paths:**
- **No tags in CUR after 24h:** double-check W3 step 3 (cost allocation tag activation). Tags are forward-only. If tags were applied to resources BEFORE activation, those resources need to be "touched" (e.g., trigger a no-op CDK redeploy) so AWS picks them up in the next CUR cycle.
- **Tags present but no `commit_attributions` row:** add print statements to `attribute_window` and check which path each (resource_id, hour) takes. Most likely cause: the noise floor `MIN_DELTA_USD = 1.0` in `attribution.py` filters out small deltas. Lambda costs can be sub-cent per hour. Temporarily lower to `0.001` for debugging.
- **`commit_attributions` row exists but `method != 'iac_create'`:** the `resource_was_created_in_window` helper returned False. This requires the resource to NOT exist in CUR before the deploy window. If acme-demo was previously deployed, the resources already existed and the engine correctly attributes them as `deploy_window_single` (MEDIUM) instead of `iac_create` (HIGH). To get a clean Bucket A run, `cdk destroy` first then redeploy on a fresh commit — this forces all resources to be brand-new in CUR.

---

### W4 — Second deploy (introduces a "bad commit", validates re-attribution)

**Goal:** apply one of acme-demo's pre-baked bad commits (N+1, hot loop, etc.) as a real commit. Cost rises measurably. Engine attributes the rise to the bad commit.

**Steps:**

1. Pick the simplest bad commit: **N+1 Query (product-catalog)**. In `lambdas/products/handler.py`, swap the JOIN block for the `[BAD: N+1]` block (commented in the file). Commit message `feat: introduce N+1 in product list`.
2. Push. Workflow deploys with the new commit SHA in tags.
3. Run the load test for 30 minutes to make the spike visible in CUR:
   ```bash
   python scripts/load_test.py --api-url <api-gw-url> --pattern n1 --duration 1800
   ```
4. Wait 6-24h for CUR.
5. Re-run the ingest+attribute one-liner from W3 step 5.

**Verification:**
- `commit_attributions` row for the W4 commit, with non-zero `cost_delta_usd`, ideally `method='iac_create'` (since the new deploy "creates" task definition revisions etc.) or `method='deploy_window_single'` (MEDIUM) for resources that existed before.
- The W3 commit's attribution still exists.

---

### W5 — Final report + decision

**Goal:** results captured, decision made on Sprint 2 readiness.

**Steps:**

1. Write `docs/results/m7-results.md` with:
   - Wall-clock from W3 push → first `commit_attributions` row materialized.
   - Number of rows per (method, confidence).
   - Total testbed AWS spend incurred during M7.
   - Tag activation gotchas encountered.
2. Decide:
   - **Bucket A HIGH rows present and dollar amounts plausible?** → moat works. Sprint 2 unblocked.
   - **Bucket A doesn't fire (only Bucket B-fallback / C):** debug attribution.py before Sprint 2. Common gap: `resource_was_created_in_window` is too strict for resources whose CUR-visible "creation" lags actual creation by many hours.
   - **Tag activation impossible without re-deploys:** document this in Sprint 2 onboarding as a known UX gap; consider a pre-deploy "warmup" recommendation.
3. Optional tear-down: `cdk destroy` if Carl doesn't want acme-demo running indefinitely.

---

## 3. Risk register

- **acme-demo not deployed yet:** if this is the first deploy ever, `cdk bootstrap` may need to run interactively. Workflow handles it. If it fails, Carl runs `cdk bootstrap` locally with his AWS creds first.
- **Cost allocation tag activation lag:** AWS takes a few hours to surface new tags in the activatable list. Don't panic if they're not there immediately after W3 step 2.
- **CUR delivery lag:** standard 4-12h, occasionally 24h+. M7 takes a calendar week to fully validate. Don't rush.
- **No Split Cost Allocation Data on this workload:** acme-demo is Lambda+RDS, not ECS. Bucket B HIGH (`split_cost_allocation`) won't fire. Validate it later with a different workload (or a customer who has ECS Fargate). This is a known limitation, not a failure.
- **`record_deploy.py` requires the repo to be CONNECTED in Optimis first** (W2). If Carl forgets, the API returns 404 and W3 step 1 fails at the record-deploy step.
- **IAM permissions for record_deploy.py:** the script calls `cloudformation:ListStackResources` + `lambda:GetFunctionConfiguration` + `sts:GetCallerIdentity`. Most CDK-deploy IAM users already have these. If not, add to the workflow's IAM user.
- **`record_deploy.py` mis-tagging "create" for unchanged resources on subsequent deploys:** intentional. The attribution engine's `resource_was_created_in_window` check gates Bucket A correctly — only resources actually new in CUR get attributed as iac_create.

---

## 4. End-of-task

1. Carl runs the AWS-side steps (W1, W2, push trigger, console tag activation, observe).
2. Claude session re-runs the ingest/attribute one-liner after each CUR window (W3 step 5, W4 step 5) and reports row counts + sanity checks.
3. Final report `docs/results/m7-results.md` written and committed.
4. **This plan file is preserved** — M7 is a reusable runbook.

---

## 5. What this plan does NOT do (deferred)

- CloudFormation one-click stack for new customer onboarding → Sprint 2 W2.
- `POST /v1/aws-accounts` + `/test` endpoints → Sprint 2 W3.
- `/dashboard/aws-accounts` UI → Sprint 2 W4.
- IAM least-privilege lockdown of Optimis-side credentials → Sprint 2 W6.
- Slack digest → Sprint 2 W5.
- Native CDK support in the `optimis-labs/optimis` GitHub Action → Sprint 2.5 polish (the `record_deploy.py` script proves the contract works without touching the published action).
- ECS Fargate workload to validate Bucket B HIGH (`split_cost_allocation`) → either part of Sprint 2's first paying customer if they have ECS, or a separate "M7.5 — ECS validation" workstream later.
