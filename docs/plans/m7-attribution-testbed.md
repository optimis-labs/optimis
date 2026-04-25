# M7 — End-to-End Attribution Testbed

**Status:** ready to execute, self-contained
**Owner:** Carl (AWS hands-on) + executing Claude session (code/plan)
**Prereq:** Honest-product-refactor shipped (April 2026). All Sprint 1 build done. Carl's personal AWS account `160631388992` connected with 581 Bucket-C-only rows.
**Outcome:** the bucketing engine in `api/app/services/attribution.py` produces a real Bucket A attribution row (HIGH confidence, `iac_create` method) tied to a real commit, derived from real AWS CUR data with a real `optimis:commit_sha` tag — observable in the deployed dashboard. This is the first time the moat runs end-to-end.

> **Why M7 before Sprint 2:** Sprint 2 ships a customer onboarding flow. If we onboard a customer now, every row they see lands in Bucket C ("organic") because no one has wired the Terraform module + Action into their IaC yet. M7 proves the wiring works. Until M7 passes, the product has no moat to demo. Once M7 passes, Sprint 2 onboards customers to a product that demonstrably attributes their spend to commits.

---

## 0. Decisions (locked before execution)

1. **Testbed lives in this monorepo** under `testbed/` rather than a fresh `dify-aws-testbed` repo. Reason: zero new repo overhead, zero cross-org auth juggling, and Carl wants to ship fast. The `testbed/` directory is gitignored from production deploys (Vercel only ships `web/`). If/when we want public proof, we move it to its own repo at the end.
2. **Workload: tiny ECS Fargate service, no RDS, no Dify.** A single task running `nginx:alpine` behind an ALB, ping itself once a minute. Spend < $15/month. Exercises ECS Split Cost Allocation Data (Bucket B) and ALB+ECS resource creation (Bucket A) without touching RDS/EKS/Lambda complexity. Dify is too heavy for a smoke test.
3. **AWS account:** reuse Carl's existing `160631388992` (no new account). Keeps the existing CUR + S3 wiring unchanged. Tag isolation via `optimis:env=testbed`.
4. **Region:** `us-east-1` to match the existing `connected_aws_accounts` row.
5. **Cost Allocation Tag activation is the first step**, before any deploy. Tags are forward-only — costs incurred before activation can never be attributed retroactively. We activate `optimis:commit_sha`, `optimis:service`, `optimis:created_by_commit`, `optimis:last_modified_by_commit`, `optimis:environment`, `optimis:env`.
6. **Validation cadence:** CUR delivers ~hourly with 4-12h delay typical, up to 24h worst case. Plan one calendar week. Each test step waits for CUR to catch up before assertion.
7. **No Slack digest, no IAM lockdown, no PR-comment gate.** Those are Sprint 2 / polish. M7 is purely "does Bucket A and B produce non-zero, correct attributions on real data."
8. **Don't add commits trailers.** Per global CLAUDE.md.

---

## 1. Pre-flight context

**The moat (verbatim from CLAUDE.md):** every attribution row carries `method` + `confidence`. No competitor does this. M7 is the first run where those columns are populated by Bucket A or B (HIGH confidence). Today they're 100% Bucket C ("organic", N/A confidence) on Carl's 581 rows because no resource has any `optimis:*` tag.

**What's already built that M7 leverages, no changes:**
- `api/app/services/attribution.py` — engine with Bucket A/B/C paths, baseline computation, multiple-deploy disambiguation. 323 lines.
- `api/app/services/cur_ingest.py` — DuckDB-on-Parquet CUR reader. Already pulls `commit_sha` and `service_tag` from `resource_tags`. 428 lines.
- `api/app/routes/ingest.py:POST /v1/ingest/deploy` — writes `deploys` row, parses `terraform_plan_json` for IaC changes.
- `action/` — GitHub Action with `record` mode. Posts deploy manifest, parses `terraform show -json`, asserts tags.
- `action/terraform-module/` — emits `optimis:commit_sha`, `optimis:service`, `optimis:environment` etc. as a `tags` map for `provider "aws" { default_tags { tags = ... } }`.

**What M7 needs that doesn't exist yet:**
- `testbed/` directory: Terraform IaC for the smoke workload + a GitHub workflow + a `.optimis.yml`.
- AWS console: Cost Allocation Tag activation, Split Cost Allocation Data toggle for ECS.
- One real `terraform apply` from a tagged commit.
- A redeploy from a second commit to exercise Bucket B.

**Cost ceiling:** target ≤ $15/mo while testbed is up. We tear it down after M7 passes (or keep it as a permanent demo if Carl wants).

**API key for the Action:** the `API_KEY` env var on Vercel (`73b6...`). Needs to live as a GitHub repo secret `OPTIMIS_API_KEY` on `optimis-labs/optimis`.

---

## 2. Workstreams

Strict serial. Each step is verified before moving on. Use TaskCreate.

### W1 — Activate Cost Allocation Tags (forward-only; do this FIRST)

**Why first:** AWS Cost Allocation Tag activation is forward-only. Costs incurred before activation can never be attributed retroactively. Doing this before deploying the testbed means the very first hour of testbed cost has tag visibility in CUR.

**Steps:**

1. AWS Console → **Billing & Cost Management** → **Cost Allocation Tags** → **User-defined cost allocation tags**.
2. Activate (`Status: Active`) each of these — they will appear here only after at least one resource has been tagged with them, OR you can pre-create them by running a no-op `aws ec2 create-tags` against any throwaway resource. Easiest: deploy the testbed first (W3), then come back here. **Override of order:** do W3 first, then this W1.

   **Update:** swap W1 ↔ W3 ordering. The actual order is W2 → W3 → W1 → W4 → W5. The tags must exist on a resource before AWS Console will list them as activatable. Update TaskCreate accordingly.

3. Activate these tags:
   - `optimis:commit_sha`
   - `optimis:created_by_commit`
   - `optimis:last_modified_by_commit`
   - `optimis:service`
   - `optimis:environment`
   - `optimis:env`

4. Also enable **Split Cost Allocation Data** for ECS:
   - **Billing & Cost Management** → **Cost Allocation Data** → **Split Cost Allocation Data** → Enable for ECS.
   - This enables the `split_line_item_split_cost` and `split_line_item_parent_resource_id` columns in CUR that Path 1 of `attribution.py` reads.

**Verification:** Cost Allocation Tags page shows all six tags as `Active`. Split Cost Allocation Data shows ECS as enabled.

---

### W2 — Pre-stage testbed code (no deploy yet)

**Goal:** complete code lives in `testbed/` ready to `terraform init && apply`. Nothing deploys until W3.

**Files to create:**

#### `testbed/.gitignore`
```
.terraform/
*.tfstate
*.tfstate.backup
.terraform.lock.hcl
plan.json
plan.binary
```

#### `testbed/.optimis.yml`
```yaml
# Optimis service mapping for the testbed.
# Maps logical service names → repo paths + AWS tags.
services:
  - name: nginx-edge
    team: testbed
    repo_paths:
      - testbed/
    aws_tags:
      - optimis:service: nginx-edge
```

#### `testbed/main.tf`
```hcl
terraform {
  required_version = ">= 1.7"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }

  # Use a remote backend later; local state is fine for the smoke test.
  # If you want remote state in S3, uncomment + bootstrap:
  # backend "s3" { bucket = "optimis-testbed-tfstate" key = "testbed.tfstate" region = "us-east-1" }
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = module.optimis_tags.tags
  }
}

module "optimis_tags" {
  source            = "../action/terraform-module"
  commit_sha        = var.optimis_commit_sha
  created_by_commit = var.optimis_created_by_commit
  service           = "nginx-edge"
  environment       = "testbed"
  extra_tags        = { "optimis:env" = "testbed" }
}

# --- Networking (use the default VPC to keep this minimal) ---
data "aws_vpc" "default" { default = true }
data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# --- Security group: allow 80 in, all out ---
resource "aws_security_group" "alb" {
  name_prefix = "optimis-testbed-alb-"
  vpc_id      = data.aws_vpc.default.id
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "task" {
  name_prefix = "optimis-testbed-task-"
  vpc_id      = data.aws_vpc.default.id
  ingress {
    from_port       = 80
    to_port         = 80
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# --- ALB ---
resource "aws_lb" "edge" {
  name               = "optimis-testbed"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = data.aws_subnets.default.ids
}

resource "aws_lb_target_group" "edge" {
  name        = "optimis-testbed-tg"
  port        = 80
  protocol    = "HTTP"
  vpc_id      = data.aws_vpc.default.id
  target_type = "ip"
  health_check { path = "/" matcher = "200" }
}

resource "aws_lb_listener" "edge" {
  load_balancer_arn = aws_lb.edge.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.edge.arn
  }
}

# --- ECS Fargate ---
resource "aws_ecs_cluster" "main" {
  name = "optimis-testbed"
}

resource "aws_iam_role" "task_exec" {
  name = "optimis-testbed-task-exec"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "task_exec" {
  role       = aws_iam_role.task_exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_ecs_task_definition" "edge" {
  family                   = "optimis-testbed-edge"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.task_exec.arn
  container_definitions = jsonencode([{
    name      = "nginx"
    image     = "public.ecr.aws/nginx/nginx:${var.image_tag}"
    essential = true
    portMappings = [{ containerPort = 80, protocol = "tcp" }]
  }])
}

resource "aws_ecs_service" "edge" {
  name            = "optimis-testbed-edge"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.edge.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = data.aws_subnets.default.ids
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.edge.arn
    container_name   = "nginx"
    container_port   = 80
  }

  # Propagate tags from task definition to tasks; required for Split Cost Allocation Data.
  propagate_tags                     = "TASK_DEFINITION"
  enable_ecs_managed_tags            = true
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 200
}

output "alb_dns" { value = aws_lb.edge.dns_name }
```

#### `testbed/variables.tf`
```hcl
variable "optimis_commit_sha" {
  type        = string
  description = "Set by the Optimis GitHub Action via TF_VAR_optimis_commit_sha."
}

variable "optimis_created_by_commit" {
  type        = string
  description = "Set on first apply only, locked thereafter."
  default     = null
}

variable "image_tag" {
  type        = string
  description = "nginx image tag — bumped per deploy to exercise Bucket B."
  default     = "1.27-alpine"
}
```

#### `.github/workflows/testbed-deploy.yml` (repo-root, not under testbed/)
```yaml
name: Testbed deploy

on:
  push:
    branches: [main]
    paths: ["testbed/**", ".github/workflows/deploy.yml"]
  workflow_dispatch: {}

jobs:
  apply:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write    # for AWS OIDC if you wire it; otherwise use access keys
    defaults:
      run:
        working-directory: testbed
    env:
      TF_VAR_optimis_commit_sha: ${{ github.sha }}
    steps:
      - uses: actions/checkout@v4

      - uses: aws-actions/configure-aws-credentials@v4
        with:
          aws-region: us-east-1
          aws-access-key-id:     ${{ secrets.AWS_ACCESS_KEY_ID }}
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}

      - uses: hashicorp/setup-terraform@v3
        with: { terraform_version: 1.7.5 }

      - run: terraform init
      - run: terraform plan -out=plan.binary
      - run: terraform show -json plan.binary > plan.json
      - run: terraform apply -auto-approve plan.binary

      - uses: optimis-labs/optimis@main   # or pin a SHA once stable
        with:
          mode: record
          api_url: https://optimis-labs.vercel.app
          api_key: ${{ secrets.OPTIMIS_API_KEY }}
          terraform_plan_json: testbed/plan.json
          inject_tags: "true"
```

**Verification:** `cd testbed && terraform init && terraform plan -var optimis_commit_sha=local-test`. Plan should show ~10 resources. If it fails, fix typos before W3.

---

### W3 — First deploy (Bucket A: IaC creation)

**Goal:** apply the testbed for the first time. Every resource carries `optimis:commit_sha=<commit>` and `optimis:created_by_commit=<commit>` by virtue of `default_tags`. Within ~24h, CUR rows for these new resources have those tags present. Within an hour after the next CUR ingest, `attribution.py` writes `commit_attributions` rows with `method=iac_create`, `confidence=HIGH`.

**Steps:**

1. **GitHub repo secrets** on `optimis-labs/optimis`:
   - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` — IAM user with permission to manage ECS/ALB/IAM in account `160631388992`. **Use a NEW IAM user scoped to ECS/ELB/IAM/EC2 — do not reuse the CUR-read-only user.** Document the policy inline in `testbed/README.md` (W7).
   - `OPTIMIS_API_KEY` — value of the `API_KEY` env var on Vercel.

2. **First commit** (`feat: add testbed nginx service`): everything in W2 + the action/workflow. Push to `main`. The workflow runs:
   - `terraform apply` creates the cluster, service, task, ALB, target group, security groups (~10 resources).
   - The `optimis-labs/optimis` action reads `plan.json`, posts `POST /v1/ingest/deploy` with the create deltas + commit SHA + the resource list.

3. **Manual sanity check immediately after apply:**
   ```bash
   aws ecs list-tags-for-resource \
     --resource-arn $(aws ecs describe-services --cluster optimis-testbed \
       --services optimis-testbed-edge --query 'services[0].serviceArn' --output text)
   ```
   Should include `optimis:commit_sha`, `optimis:created_by_commit`, `optimis:service=nginx-edge`.

4. **Now go back to W1 and activate the cost allocation tags** in the Billing console (they only show up as activatable once present on a resource).

5. **Wait for CUR.** AWS publishes new CUR Parquet files multiple times daily; restatements happen for ~72h. Wait at least **6 hours** before the next step; ideally **24 hours**.

6. **Trigger ingestion + attribution:**
   ```bash
   cd api && uv run python -c "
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
- Supabase: `commit_attributions` table has at least one row with the testbed commit SHA and `method='iac_create'` and `confidence='HIGH'`.
- Supabase: `resource_costs` rows for the new ECS cluster/ALB carry `commit_sha=<the testbed commit SHA>` and `service_tag='nginx-edge'`.
- Dashboard `/dashboard/spend` (if shipped) or direct query: testbed commit appears with a non-zero attributed delta.

**If the verification fails:**
- **No tags in CUR after 24h:** check that you actually activated the tags in W1 step 6, AND that the resources were created AFTER activation. If you created them first (which the swap-of-order asks you to), you have to wait for the next CUR cycle after activation. May need to re-trigger by scaling the service to 0 then back to 1.
- **Tags present but no `commit_attributions` row:** instrument `attribute_window` with logging to see which path each (resource_id, hour) takes. Most likely cause: baseline lookback returns 0 prior cost so `delta < MIN_DELTA_USD`. Adjust `MIN_DELTA_USD = 0.01` in `attribution.py` for the test, revert after.
- **`commit_attributions` row but wrong method:** read §4.4 of `attribution-engine.md` against the actual CUR row. Most likely: missing `split_line_item_split_cost` (Bucket B will degrade to deploy_window_single).

---

### W4 — Second deploy (Bucket B: code change with SHA tag)

**Goal:** redeploy with a new image tag. Every task in the new revision carries the new `optimis:commit_sha`. Split Cost Allocation Data attributes per-task hourly cost to the new SHA. Engine writes `commit_attributions` with `method='split_cost_allocation'` (or `deploy_window_single` if Split is unavailable).

**Steps:**

1. Edit `testbed/variables.tf` → change `image_tag` default to `1.27.1-alpine`.
2. Commit (`chore: bump nginx tag to 1.27.1-alpine`). Push.
3. Workflow runs, `terraform apply` updates the task definition, ECS rolls the service.
4. Sanity check the new task tags:
   ```bash
   aws ecs list-tasks --cluster optimis-testbed --service-name optimis-testbed-edge \
     --query 'taskArns[0]' --output text \
     | xargs -I{} aws ecs list-tags-for-resource --resource-arn {}
   ```
   Should show `optimis:commit_sha=<W4 commit>`.
5. **Wait at least 6h** for CUR + Split Cost Allocation Data (the Split data lags 24h typically).
6. Re-run the ingest+attribute one-liner from W3 step 6.

**Verification:**
- `resource_costs` rows for the ECS task during the rollover hour have BOTH old and new commit SHAs (as separate rows, one per task task SHA).
- `commit_attributions` table has a new row with the W4 commit SHA, `method='split_cost_allocation'` (preferred) or `method='deploy_window_single'` (fallback if Split unavailable), `confidence='HIGH'` or `'MEDIUM'` respectively.
- The W3 commit's attribution still exists (not blown away by re-ingest — verify via `commit_attributions.commit_sha`).

---

### W5 — Final report + decision

**Goal:** decide whether to (a) tear down testbed and move to Sprint 2, (b) keep testbed as a permanent demo, or (c) iterate on attribution if the results are wrong.

**Steps:**

1. Write `docs/results/m7-results.md` with:
   - Total testbed AWS spend incurred (read from CUR).
   - Number of `commit_attributions` rows produced per method.
   - Confidence distribution.
   - Wall-clock from deploy → attribution visible (deploy push timestamp vs `commit_attributions.created_at`).
   - Any tag-activation gotchas / config caveats.

2. Decision:
   - **All HIGH-confidence Bucket A + B rows present?** → moat works. Proceed to Sprint 2.
   - **Bucket A works, B doesn't (Split unavailable):** ship Sprint 2 anyway, document Bucket B as "requires Split Cost Allocation Data activation by customer." This is fine — `deploy_window_single` is the documented fallback at MEDIUM confidence.
   - **Bucket A produces wrong dollar amounts:** debug attribution.py before Sprint 2. Most likely cause: baseline computation; the 14-day lookback is empty so `delta = total_cost`. May need a special-case for "first-ever appearance of a resource" → attribute full cost as iac_create, no baseline subtraction needed (the engine already does this — verify).

3. Tear-down (if chosen):
   ```bash
   cd testbed && terraform destroy -auto-approve -var optimis_commit_sha=teardown
   ```
   Wait for CUR to ingest the missing-resource state, re-run attribution. Verify no orphan `commit_attributions` rows for the W4 commit after teardown — the engine should not invent new attributions for a resource that no longer exists.

---

## 3. Risk register

- **Cost overrun:** the testbed is ALB ($16/mo bare) + Fargate (.25 vCPU 0.5GB ≈ $7/mo) + a couple of public IPs (~$3/mo) = **~$26/mo if left running**. Slightly over the $15 target. Mitigation: tear down after W5. Or skip the ALB and put the task on a public IP directly (drops to ~$10/mo) — but loses the "real-world web app" smoke value. Acceptable.
- **Tag activation oversight:** if W1 is skipped or done after W3, the first-deploy CUR rows have no tag visibility and Bucket A produces no attribution. Mitigation: explicit re-test after activation, possibly forcing an ECS task replacement.
- **CUR delivery lag:** standard 4-12h, occasionally 24h+. M7 takes a calendar week to fully validate. Don't rush.
- **Split Cost Allocation Data not enabled:** Bucket B degrades to `deploy_window_single`. Acceptable for M7; document as a Sprint 2 onboarding step.
- **AWS IAM blast radius:** the new IAM user for the GitHub Action needs ECS/ELB/IAM/EC2 write. That's broad. Mitigation: scope to the testbed resources via tag-based IAM conditions (`optimis:env=testbed`). Document in `testbed/README.md`.
- **Terraform state in repo:** `.gitignore` excludes `*.tfstate`. Local state is fine for this smoke test; the CI runner re-creates state per run, which is wrong long-term but acceptable for a few deploys. Migrate to S3 backend if M7 extends past a week.

---

## 4. End-of-task

1. Commit all `testbed/` files plus this plan (already committed).
2. Carl runs the AWS-side steps (W1, W3 step 1, W4 manual checks, W5 teardown).
3. Claude session re-runs the ingest/attribute one-liner after each CUR window (W3 step 6, W4 step 6) and reports the row counts.
4. Final report written to `docs/results/m7-results.md` and committed.
5. Plan file is preserved (not deleted) — M7 is a reusable runbook for any future cloud or workload validation.

---

## 5. What this plan does NOT do (deferred to Sprint 2 explicitly)

- CloudFormation one-click stack for new customer onboarding.
- `POST /v1/aws-accounts` + `/test` endpoints.
- `/dashboard/aws-accounts` UI.
- IAM least-privilege lockdown of Optimis-side credentials.
- Slack digest.
- Any change to the existing `connected_aws_accounts` row for Carl.
