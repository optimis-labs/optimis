# Path to Done — Optimis Product Completion

**This is the master plan from "M7 in flight" to "the product is done."** Four phases. Each phase has a clear pass criterion and points at a sub-plan for execution detail.

Hand-offable: a fresh AI session can read this doc, pick up the current phase, and execute. Phases are strictly serial.

---

## Definition of "done"

The product attributes AWS spend to git commits with method + confidence labels, customers can self-onboard end-to-end, and we have validated the attribution moat on real billing data for both creation cost (Bucket A HIGH) and per-task drift cost (Bucket B HIGH). After completion:

- Any GitHub user with an AWS account can sign in, install a CloudFormation stack, push code, and within 24h see their commits attributed to AWS spend on a dashboard.
- Every attribution row carries a method (`iac_create`, `split_cost_allocation`, `deploy_window_single`, `organic`) and a confidence (`HIGH` / `MEDIUM` / N/A).
- A weekly Slack digest summarizes attributed spend per service per repo.
- A PR check posts an estimated cost delta comment on PRs.

Out of scope for "done": IDE extension, multi-cloud, AWS Organizations multi-account, on-prem, billing/payments.

---

## Phase 1 — Finish M7 (Bucket A validation) [in flight]

**Goal:** ≥1 row in `commit_attributions` with `method='iac_create'`, `confidence='HIGH'`, `commit_sha` matching a real `optimis-labs/acme-demo` commit. Derived from real CUR data with real `optimis:commit_sha` tags.

**Status as of 2026-04-25:**
- Tagged deploy GREEN (deploy_id `2e368e26-5532-4575-857e-2e886d9170aa`, 13 resources)
- Cost allocation tags activated in AWS console
- Load test running against `https://ho0tadix0f.execute-api.us-east-1.amazonaws.com`
- Waiting on AWS CUR delivery (4-24h)

**Execution:** see [next.md](../../../next.md) at the repo root for the lean execution checklist.

**Pass criterion:** verification query in next.md returns ≥1 `iac_create` HIGH row.

**On pass:** write `docs/results/m7-results.md`, commit, then proceed to Phase 2.

---

## Phase 2 — M7.5 — ECS workload + Bucket B validation

**Why this phase exists:** Bucket B (`split_cost_allocation`, HIGH) only fires for ECS Fargate workloads with AWS Split Cost Allocation Data enabled. Acme-demo today is Lambda+RDS+S3 — Bucket B code is shipped but unvalidated. Without this phase, we can only honestly claim Bucket A; Bucket B would be vapor.

**Scope:** add a single ECS Fargate service to acme-demo, deploy under two commits in succession, validate Bucket B fires for the second commit's drift.

**Workstreams:**

### W1 — Add ECS to acme-demo CDK stack
1. In `acme-demo/stacks/acme_store.py` add an ECS Fargate cluster + 1 service running a tiny container (e.g., `nginx:alpine` echoing requests). Single task, 0.25 vCPU / 512 MB. Behind the existing API Gateway as `/health` proxy.
2. Apply `optimis:commit_sha` and `optimis:service=health-check` tags on the task definition AND the service. Tags must propagate to task-level CUR rows for Split Cost Allocation Data to attribute them.
3. Update `acme-demo/.optimis.yml` to include the new service.
4. Verify locally via `cdk synth`.

### W2 — Enable Split Cost Allocation Data (one-time, AWS console)
1. Carl: AWS Billing Console → "Split cost allocation data" → enable for ECS. **This is the only human-in-loop step for Phase 2.**
2. Confirm in CUR settings that ECS Split Cost rows will be included.

### W3 — Deploy + validate Bucket B
1. Push the ECS-adding commit. Workflow deploys, `record_deploy.py` POSTs the manifest. New ECS service is brand-new → on next CUR cycle will attribute as Bucket A iac_create.
2. Push a SECOND commit that bumps the task definition (e.g., change container env var). New task def revision uses the new commit SHA tag, but cluster/service already exist → on next CUR cycle the per-task hourly cost should attribute via Bucket B `split_cost_allocation` HIGH for the new commit.
3. Wait for CUR (24h between deploys is ideal so each commit gets clean CUR rows).
4. Run the ingest+attribute one-liner from next.md.

**Pass criterion:** `commit_attributions` table has rows where `method='split_cost_allocation'`, `confidence='HIGH'`, `commit_sha` = the second commit's SHA.

**Status as of 2026-04-25:** Code shipped, awaiting CUR validation.
- Commit 1 (ECS add): `7e9e15a` — deployed ~22:35 UTC, Record deploy → 200
- Commit 2 (BUILD_ID bump): `63f4917` — deployed ~22:40 UTC, Record deploy → 200

**On pass:** append Bucket B section to `docs/results/m7-results.md`. Optional: leave ECS running ($30/mo) for ongoing validation, OR `cdk destroy` and document. Proceed to Phase 3.

**Time estimate:** ~1hr CDK code, 24-48h calendar wait for two CUR cycles.

---

## Phase 3 — Sprint 2 (Customer Onboarding)

**Goal:** an external customer can self-onboard from the dashboard with no human-in-loop on our side.

**Execution:** see [sprint-2-onboarding.md](sprint-2-onboarding.md) — comprehensive 7-workstream plan, already written.

**Top-line deliverables:**
- W1: schema additions (`role_arn`, `external_id`, `connected_via`, `tag_activation_state` on `connected_aws_accounts`)
- W2: one-click CloudFormation stack (cross-account IAM role with external ID = customer's `org_id`)
- W3: `POST /v1/aws-accounts` + `/test` endpoints (assume-role, validate CUR access)
- W4: `/dashboard/aws-accounts` UI (CFN button, status checks, tag activation checklist)
- W5: Slack webhook digest (per-org, weekly cron)
- W6: retire legacy `OPTIMIS_ACME_AWS_*` env-var creds, migrate Carl's account to assume-role
- W7: onboarding docs + screenshots

**Pass criterion:** Carl creates a fresh AWS account, runs through `/dashboard/aws-accounts` from a logged-out state as a brand-new GitHub user, and sees attributed spend within 24h with no manual database edits.

---

## Phase 4 — Hardening (PR Estimation + Polish)

**Goal:** the "estimation is the interface" half of the moat works as advertised.

**Workstreams:**

### W1 — Validate PR estimation gate
The code exists (`api/app/routes/estimate.py` + GitHub Action `optimis-labs/optimis@main`). On every PR, the action calls `POST /v1/estimate/pr` with terraform-plan output, gets back an estimated cost delta, posts a comment.

Validate:
1. Open a PR on `acme-demo` that adds an obviously expensive resource (e.g., `db.t3.large` instance). Action should comment with a non-zero estimated delta.
2. Open a PR with a no-cost change (README edit). Action should comment "no estimated cost change."
3. Confirm `pr_estimates` table populates correctly.

If the action doesn't run: the published action is Terraform-aware. acme-demo is CDK. Either:
- Add a CDK-aware path to the action (read CFN diff)
- OR add a `cdk diff` step in the acme-demo workflow that synthesizes a Terraform-plan-compatible JSON manifest

Pick whichever ships faster.

### W2 — Dashboard polish
After Phase 1 + 2, real attribution data exists. Validate the dashboard:
- Per-commit drilldown shows method + confidence badges correctly
- Service rollups don't double-count when multiple commits hit the same hour
- Empty states still honest (no fabricated numbers)

### W3 — Documentation
Public-facing:
- README: install + first-attribution in <10 min
- "How attribution works" doc explaining the three buckets in customer-friendly language
- Pricing/positioning page (if applicable)

**Pass criterion:** a developer who's never seen Optimis can land on the marketing site, sign up, install CFN, push a tagged commit, and see their first attribution row within an afternoon.

---

## Risk register

- **CUR delivery latency** — every phase that needs validation is gated on 4-24h CUR cycles. Total wall-clock: Phase 1 (~24h), Phase 2 (~48h), Phase 3 (~24h), Phase 4 (~24h). Roughly one calendar week minimum.
- **Bucket B requires Split Cost Allocation Data** — if AWS console toggle isn't done, Phase 2 fails silently. Document prominently.
- **Cost allocation tags are forward-only** — every new tag we introduce needs a console activation. Phase 2 introduces no new tag names (reuses `optimis:commit_sha` + `optimis:service`). Phase 3 may surface new tags in customer accounts; Sprint 2 W4 includes the activation checklist UX.
- **Vercel deploy is fork-based** — backend changes go live only after Carl's friend syncs the fork. Bake delays into ETA when planning.
- **`optimis-cur-reader` IAM creds are read-only on CUR S3.** Cannot inspect/manage CFN/Lambda/RDS/ECS. Use Carl's deploy creds (the same ones in `acme-demo` GH secrets) or AWS console for AWS state inspection.

---

## What this plan does NOT cover

- Authentication for non-GitHub OAuth providers
- Multi-cloud (GCP, Azure)
- AWS Organizations parent/child account sprawl
- IDE extension
- A real billing/payments system
- Security audit / SOC2

These are post-"done" concerns.
