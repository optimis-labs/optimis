# Sprint 2 — Customer Onboarding

**Status:** ready to execute, self-contained
**Owner:** executing Claude session
**Prereq:** [m7-attribution-testbed.md](m7-attribution-testbed.md) PASSED — at least one Bucket A `commit_attributions` row with HIGH confidence visible in the dashboard, derived from real CUR data with real `optimis:commit_sha` tags. **Do not start Sprint 2 without M7 results.** Reason: Sprint 2 onboards customers to a product whose moat is "method + confidence per attribution." If M7 hasn't proven the moat works on Carl's own AWS, onboarding any customer puts them in a state where 100% of their data is Bucket C ("organic") and the product looks like every other cost dashboard.

**Outcome:** a fresh customer can (1) click a one-click CloudFormation link from `/dashboard/aws-accounts`, (2) complete the cross-account IAM role setup, (3) connect their AWS via the UI with a green/red status check, (4) see real CUR data flow into their dashboard within 24h, (5) get instructions to wire the Terraform module + GitHub Action so Bucket A/B attributions start appearing on subsequent deploys, and (6) receive a weekly Slack digest summarizing attributed spend.

This sprint takes Optimis from "works for Carl with a hand-bound AWS account row" to "a customer self-serves end-to-end."

---

## 0. Decisions (locked before execution)

1. **Customer #1 identity:** unknown at time of writing. Sprint 2 is built generically — no customer-specific copy. Capture the customer's name/contact in `docs/customers/customer-001.md` once chosen.
2. **CloudFormation only, not Terraform-for-Terraform-customers.** CFN is universal and one-click via the AWS console. Terraform-using customers can translate the role spec themselves. Document the IAM JSON in the README so they have a portable spec.
3. **AWS side: cross-account IAM role with external ID.** Optimis-side AWS account (TBD: Carl provisions a fresh AWS account `OPTIMIS_PROD_ACCOUNT_ID` as a sub-account of optimis-labs) assumes the customer's role. External ID = the customer's `org_id` UUID (deterministic, non-secret-but-unguessable).
4. **No multi-account / AWS Organizations support.** One CloudFormation stack = one AWS account. Customers with multiple accounts run the stack per account. Documented as a v2 limitation.
5. **Tag-activation onboarding is a checklist, not automation.** AWS does not allow programmatic activation of cost allocation tags via API. Customer must activate them in the Billing console; we surface this as a checklist with screenshots in the onboarding UI and re-check status via the existence of tagged columns in CUR after first ingest.
6. **Slack digest:** webhook-only. Per-org. No OAuth Slack app for v1. Customer pastes a webhook URL; we POST a Markdown summary on a weekly cron.
7. **IAM lockdown of existing Optimis-side creds:** the existing access keys in `OPTIMIS_ACME_AWS_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` get retired in W6, replaced with `sts.assume_role` per-account. The script `api/scripts/rebind_owner_aws.py` gets updated to support both modes (legacy keys + assume-role) for the migration window.
8. **Don't add commits trailers.** Per global CLAUDE.md.
9. **Don't add a "demo mode" toggle.** Honest-product-refactor explicitly rejected this. Out of scope.

---

## 1. Pre-flight context

**M7 outputs we depend on:**
- `commit_attributions` rows visible per real commit with `method` + `confidence`.
- The full `terraform-module/` + GitHub Action wiring is proven on at least one workload.
- We know the typical CUR lag (4-24h) so the onboarding UX can set expectations honestly.

**Architecture refresher (post-honest-refactor):**
- Web on Vercel; FastAPI on Vercel via `experimentalServices`; Supabase Postgres.
- Auth: Supabase GitHub OAuth, server-side personal-org auto-creation in `api/app/auth.py:get_current_org`.
- AWS access today: hard-coded IAM user keys in `OPTIMIS_ACME_AWS_ACCESS_KEY_ID/_SECRET_ACCESS_KEY` env vars. **This is what Sprint 2 replaces.**
- `connected_aws_accounts` row carries `org_id`, `aws_account_id`, `cur_bucket`, `cur_prefix`, `regions`, `status`. Sprint 2 adds: `role_arn`, `external_id`, `connected_via` (one of `legacy_keys` | `assume_role`), `last_test_status`, `last_test_at`, `tag_activation_state` (jsonb).

**Key tables (additions in W1):** see migration spec in W1.

**Tests today:** 54 pass, 1 skipped. Sprint 2 adds tests per workstream — final target ≥ 70.

**Carl's existing setup is the canary** for the assume-role migration. After W6 the `connected_aws_accounts` row for `160631388992` should be `connected_via='assume_role'` with the role ARN populated. The legacy IAM user gets deleted last.

---

## 2. Workstreams

Strict serial unless noted. Each workstream is verified before proceeding. Use TaskCreate.

### W1 — Schema additions for assume-role + onboarding state

**Goal:** Postgres schema can store everything the onboarding flow produces and reads.

**Migration:** `api/migrations/00X_aws_accounts_onboarding.py` (Alembic). Renumber to whatever's next. Schema:

```python
op.add_column("connected_aws_accounts",
    sa.Column("role_arn", sa.Text(), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("external_id", sa.Text(), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("connected_via", sa.Text(), nullable=False, server_default="legacy_keys"))
op.add_column("connected_aws_accounts",
    sa.Column("last_test_status", sa.Text(), nullable=True))   # green | red | unknown
op.add_column("connected_aws_accounts",
    sa.Column("last_test_at", sa.DateTime(timezone=True), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("last_test_error", sa.Text(), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("tag_activation_state", postgresql.JSONB(), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("split_cost_allocation_state", sa.Text(), nullable=True))   # enabled | disabled | unknown
op.add_column("connected_aws_accounts",
    sa.Column("slack_webhook_url", sa.Text(), nullable=True))
op.add_column("connected_aws_accounts",
    sa.Column("slack_digest_enabled", sa.Boolean(), nullable=False, server_default="false"))

op.create_check_constraint("connected_aws_accounts_via_check",
    "connected_aws_accounts",
    "connected_via in ('legacy_keys', 'assume_role')")
```

**`connected_via='legacy_keys'`** means: read CUR with the env-var IAM user (current behavior).
**`connected_via='assume_role'`** means: STS AssumeRole into `role_arn` with `external_id`, then read CUR.

`tag_activation_state` payload shape:
```json
{
  "checked_at": "2026-04-30T...",
  "active": ["optimis:commit_sha", "optimis:service"],
  "missing": ["optimis:created_by_commit", "optimis:environment"]
}
```

**Verification:**
- `cd api && uv run alembic upgrade head` clean.
- `pytest tests/test_schema.py` passes.
- Existing `connected_aws_accounts` row for Carl gets `connected_via='legacy_keys'` by default — unchanged behavior.

---

### W2 — CloudFormation template + IAM role spec

**Goal:** drop a self-service stack at `aws/optimis-connection.cfn.yml` that any customer can launch via a one-click console URL. Stack creates the cross-account role with least privilege.

**File:** `aws/optimis-connection.cfn.yml`

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Description: Optimis cross-account read role for CUR + cost allocation introspection.

Parameters:
  OptimisAccountId:
    Type: String
    Description: Optimis-side AWS account ID (we publish this on the onboarding page).
  ExternalId:
    Type: String
    Description: External ID — paste the value shown on the Optimis onboarding page (your org UUID). Prevents confused-deputy.
  CurBucketName:
    Type: String
    Description: Name of your CUR S3 bucket (e.g. acme-cur).

Resources:
  OptimisRole:
    Type: AWS::IAM::Role
    Properties:
      RoleName: OptimisCrossAccountRead
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal: { AWS: !Sub "arn:aws:iam::${OptimisAccountId}:root" }
            Action: sts:AssumeRole
            Condition:
              StringEquals: { "sts:ExternalId": !Ref ExternalId }
      Policies:
        - PolicyName: optimis-read
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Effect: Allow
                Action:
                  - "s3:GetObject"
                  - "s3:ListBucket"
                Resource:
                  - !Sub "arn:aws:s3:::${CurBucketName}"
                  - !Sub "arn:aws:s3:::${CurBucketName}/*"
              - Effect: Allow
                Action:
                  - "cur:DescribeReportDefinitions"
                  - "ce:GetCostAndUsage"
                  - "ce:GetTags"
                  - "ce:ListCostAllocationTags"
                Resource: "*"

Outputs:
  RoleArn:
    Value: !GetAtt OptimisRole.Arn
    Description: Paste this back into the Optimis onboarding page.
```

**One-click URL** (for the onboarding UI):
```
https://console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/quickcreate?
  templateURL=https://optimis-public.s3.us-east-1.amazonaws.com/optimis-connection.cfn.yml
  &stackName=optimis-connection
  &param_OptimisAccountId=${OPTIMIS_ACCOUNT_ID}
  &param_ExternalId=${ORG_ID}
  &param_CurBucketName=
```

The customer fills in `CurBucketName` in the console, clicks Create, and the stack output gives them the role ARN to paste back.

**Pre-publish step:** upload the template to a public S3 bucket Carl owns:
```bash
aws s3 cp aws/optimis-connection.cfn.yml s3://optimis-public/optimis-connection.cfn.yml \
  --acl public-read --content-type "text/yaml"
```

(W7 documents this step. Bucket name configurable; `optimis-public` is a placeholder.)

**Verification:** Carl manually clicks the URL with `OPTIMIS_ACCOUNT_ID=<some test account>`, `ORG_ID=test-uuid`, fills in his CUR bucket, creates the stack. Stack output shows the role ARN. Carl then runs:
```bash
aws sts assume-role \
  --role-arn arn:aws:iam::160631388992:role/OptimisCrossAccountRead \
  --external-id test-uuid \
  --role-session-name optimis-test
```
…from the OPTIMIS-side account, and gets temporary creds.

---

### W3 — Backend: AWS account connect + test endpoints

**Goal:** `POST /v1/aws-accounts` accepts the customer's AWS account ID + role ARN, persists the row with `connected_via='assume_role'`. `POST /v1/aws-accounts/{id}/test` does a real STS AssumeRole + S3 ListBucket on the CUR bucket, populates `last_test_*` fields. `GET /v1/aws-accounts` lists the org's accounts.

**Files:**
- `api/app/services/aws_assume.py` (new) — encapsulates `boto3.client("sts").assume_role(...)` plus a credential cache (15-min TTL, in-process; the role session lasts 1h by default).
- `api/app/routes/aws_accounts.py` (new) — three endpoints below.
- `api/app/schemas/aws_account.py` (new) — Pydantic models.
- Wire `aws_accounts.router` in `api/app/main.py`.

**`POST /v1/aws-accounts`**
- Body: `{aws_account_id, role_arn, cur_bucket, cur_prefix, regions, slack_webhook_url?}`
- Uses `org_id` from auth. Inserts a row with `connected_via='assume_role'`, `external_id=org_id`, `status='pending'`.
- Returns the row including the external_id the customer needs for the CFN stack.

**`POST /v1/aws-accounts/{id}/test`**
- Calls `aws_assume.assume(role_arn, external_id=org_id)`.
- With temp creds, runs `s3.list_objects_v2(Bucket=cur_bucket, Prefix=cur_prefix, MaxKeys=1)` — proves bucket access works.
- On success: `last_test_status='green'`, `status='active'`, `last_test_at=now()`.
- On failure: `last_test_status='red'`, `last_test_error=<sanitized exception>`, `status='pending'`. Return 422 with the error message.
- Probes Cost Allocation Tag activation: `ce.list_cost_allocation_tags(Status='Active', LimitFilters=['optimis:'])`. Stash the active tags in `tag_activation_state.active`.

**`GET /v1/aws-accounts`** — list for current org.

**Update `api/app/services/cur_ingest.py`:** when `account['connected_via'] == 'assume_role'`, fetch creds via `aws_assume.assume(...)` and pass them to the DuckDB httpfs config (the SQL needs `SET s3_access_key_id=...; SET s3_secret_access_key=...; SET s3_session_token=...;`). Otherwise use the existing legacy-keys path. Both code paths must coexist for the W6 migration.

**Tests:** `tests/test_aws_accounts.py` covering:
- POST happy path (mock STS + S3).
- POST validation: missing fields, invalid region.
- Test endpoint: green path with mocked successful AssumeRole + ListObjects.
- Test endpoint: red path with `ClientError` simulating `AccessDenied`.

**Verification:** Carl runs the test endpoint against his own account (after the W6 migration to assume-role) and gets `green`. The `last_test_status` column reflects this.

---

### W4 — Onboarding UI (`/dashboard/aws-accounts`)

**Goal:** a 4-step wizard:
1. Show external_id + AWS account ID input → "Launch CloudFormation" button (deep-links to the quick-create URL).
2. Customer pastes back the role ARN + CUR bucket + prefix → submit creates the `connected_aws_accounts` row.
3. Run the test endpoint, show green or red with retry. On red, show the actual error message inline.
4. Show tag activation checklist (driven by `tag_activation_state`) with screenshots and a "re-check" button. Show Split Cost Allocation Data toggle status.

**Files:**
- `web/app/(dashboard)/aws-accounts/page.tsx` — the wizard (accordion-style, all 4 steps visible).
- `web/lib/api.ts` — add `api.awsAccounts.{list, create, test}`.

**Empty-state copy** (carrying through W4 of the honest-product refactor):
- No accounts: "Connect your AWS account to start attributing spend to commits. Takes ~5 minutes."
- One account, last_test_status='red': "AWS connection broken. Last error: <error>. Re-test or remove the role and re-launch the CloudFormation stack."
- One account, green, no tags activated yet: "Connection is live. Activate cost allocation tags in the AWS Billing console (we link directly) so commit-level attribution can begin."

Link out to AWS Billing console for tag activation. Re-check button calls the test endpoint which re-fetches `tag_activation_state`.

**Verification:** Carl opens `/dashboard/aws-accounts` on the deployed Vercel app, sees his existing account post-W6 with green status, sees which tags are active.

---

### W5 — Slack digest

**Goal:** weekly Markdown summary posted to the customer's Slack webhook. Cron-driven from Vercel.

**Files:**
- `api/app/routes/digests.py` — `POST /v1/digests/run` (cron-protected via `CRON_SECRET`). For each org with `slack_digest_enabled=true`, build the digest and POST.
- `api/app/services/digest.py` — pure function: given org_id and a date range, query attributions + spend summary, format as Markdown.
- `vercel.json` — add a weekly cron schedule.

**Digest payload (example):**
```
*Optimis weekly cost report — Apr 18 - Apr 25*

*Total attributed spend:* $4,217 (-12% vs prior week)

*Top 3 commits by cost delta:*
1. <PR #142|perf: optimize user session lookups> by sarah.chen — +$920/mo (HIGH, iac_create)
2. <PR #138|feat: add payment retry queue> by priya.patel — +$620/mo (HIGH, iac_create)
3. <PR #143|fix: revert session query> by marcus.kim — -$850/mo (HIGH, split_cost_allocation)

*Bucket C (organic):* $1,840 (+3%)

<https://optimis-labs.vercel.app/dashboard/spend|View full report>
```

**Tests:** `tests/test_digest.py` — covers (a) digest formatting from fixture data, (b) skip orgs with `slack_digest_enabled=false`, (c) HTTP error from Slack does not crash the cron.

**Verification:** Carl plugs his own Slack webhook into his account, runs `POST /v1/digests/run` manually with the cron secret, sees a message in Slack.

---

### W6 — Migrate Carl off legacy keys

**Goal:** Carl's `connected_aws_accounts` row flips from `connected_via='legacy_keys'` to `'assume_role'`. The `OPTIMIS_ACME_AWS_ACCESS_KEY_ID/_SECRET_ACCESS_KEY` env vars get retired. The IAM user in `160631388992` gets deleted.

**Steps:**

1. Carl creates a new AWS sub-account under optimis-labs for the OPTIMIS-side identity (`OPTIMIS_PROD_ACCOUNT_ID`). Captures the account ID. Sets the env var on Vercel: `OPTIMIS_AWS_ACCOUNT_ID=<id>`.
2. Carl runs the W2 CloudFormation in his own AWS account `160631388992`, with `OptimisAccountId=<OPTIMIS_PROD_ACCOUNT_ID>`, `ExternalId=<his org UUID>`, `CurBucketName=acme-store-cur`. Captures the role ARN.
3. Carl opens `/dashboard/aws-accounts`, fills in the form, hits Test → green.
4. Update Carl's row directly:
   ```sql
   UPDATE connected_aws_accounts
   SET connected_via = 'assume_role',
       role_arn = '<from step 2>',
       external_id = '<his org UUID>'
   WHERE org_id = '<carl-org>' AND aws_account_id = '160631388992';
   ```
5. Trigger an ingest manually with the assume-role path. Verify CUR data still flows.
6. Delete the legacy IAM user from `160631388992`. Remove `OPTIMIS_ACME_AWS_ACCESS_KEY_ID/_SECRET_ACCESS_KEY` from Vercel.
7. Re-run a smoke ingest after the env vars are removed to verify legacy_keys path is fully bypassed.
8. Now safe to delete the legacy_keys code path from `cur_ingest.py` and `aws_assume.py`. Optional cleanup; keep the column with check constraint allowing only `assume_role` in the next migration.

**Verification:** Vercel cron hits `POST /v1/ingest/cur/run`, ingests from Carl's account via assume-role, no env-var creds anywhere. Carl's dashboard shows fresh data within 24h.

---

### W7 — Docs + customer-facing onboarding guide

**Goal:** a customer can self-onboard without talking to Carl.

**Files:**
- `docs/onboarding/aws-account.md` — step-by-step with screenshots: CFN stack launch, role ARN paste, test, tag activation, Split Cost Allocation Data activation, GitHub Action wiring (links to `m7-attribution-testbed.md`'s testbed Terraform as a worked example).
- `docs/onboarding/troubleshooting.md` — common errors with sanitized examples: `AccessDenied`, `NoSuchBucket`, missing tag activation, missing Split data, IAM permission boundaries.
- `aws/README.md` — describes the CFN template, how to publish updates to the public S3 bucket, security model.
- Update `optimis/CLAUDE.md` — change "Current Phase" from "Post-discovery" to "Customer onboarding live; first paid customer onboarding next."

**Verification:** Carl reads `docs/onboarding/aws-account.md` end-to-end and confirms a non-Carl could follow it. (Or have a friend try.)

---

## 3. End-of-task

1. Commits in 3-5 well-scoped commits:
   - "Schema: assume-role + onboarding state" — W1
   - "CloudFormation template + IAM role spec" — W2 + W7 partial
   - "AWS accounts connect/test API + assume-role ingest" — W3
   - "Onboarding UI + AWS account wizard" — W4
   - "Slack digest" — W5
   - "Migrate Carl to assume-role; drop legacy keys" — W6 + W7 complete
2. Wait for Vercel auto-deploy after each.
3. Smoke test on deployed site as Carl after W6:
   - `/dashboard/aws-accounts` shows his connection as green, assume-role.
   - Trigger a manual ingest, see fresh CUR data within 30 minutes.
   - Slack webhook fires on next weekly cron.
4. Final report — comparable to the M7 results doc — written to `docs/results/sprint-2-results.md`. Include:
   - Total time customer #1 spent onboarding.
   - Cost-allocation-tag activation lag (often the biggest UX gap).
   - First Bucket A attribution timestamp post-onboarding.
5. Plan file is preserved (do not delete) — Sprint 2 is a reusable runbook for any future onboarding-flow refactor.

---

## 4. Out of scope (do NOT address here)

- Multi-account / AWS Organizations consolidated billing.
- Non-Terraform IaC (CDK, Pulumi, raw CloudFormation customer infra).
- Lambda, EKS, ECS-on-EC2-mode attribution depth (Bucket B for these workloads requires extra plumbing — see `attribution-engine.md` open-risks section).
- Decorator SDK for code-level cost labeling.
- PR-time cost estimator gate (`action/` preview mode is left as-is).
- Non-AWS clouds (per ADR-003).
- "Demo mode" toggle. Killed by honest-product-refactor and not coming back.

---

## 5. Open risks (read before starting)

- **Customer #1 not chosen yet.** Sprint 2 is built generic. If a specific customer signs before W4, gate-check the wizard copy against their actual context.
- **CFN template publication: who owns the public S3 bucket?** Carl. Document the deploy step in `aws/README.md`. If/when we want HTTPS-only without a bucket, GitHub raw URL works as a fallback (`https://raw.githubusercontent.com/optimis-labs/optimis/main/aws/optimis-connection.cfn.yml`) but loses the one-click console URL ergonomics.
- **STS session refresh.** AssumeRole returns 1h credentials by default. The CUR ingest job runs hourly, so no refresh needed for that. The `/test` endpoint is one-shot. If we add long-running ingest jobs, they must re-AssumeRole on STS expiry.
- **Cost Allocation Tag activation is forward-only.** A customer who activates tags AFTER deploying tagged resources will see Bucket-C-only data until they re-deploy. Onboarding doc must lead with "activate tags BEFORE first deploy."
- **Split Cost Allocation Data costs $$.** AWS charges per-record for Split data. Document the cost trade in onboarding (~$10/mo per heavy ECS workload).
- **`OPTIMIS_PROD_ACCOUNT_ID` provisioning.** Carl must set up a dedicated AWS sub-account before W6. If he reuses an existing account, document that, but a dedicated one is cleaner for IAM blast-radius reasons.
