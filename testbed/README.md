# Optimis M7 Testbed

A minimal AWS workload (single ECS Fargate task behind an ALB) used to validate the Optimis attribution engine end-to-end. See [docs/plans/m7-attribution-testbed.md](../docs/plans/m7-attribution-testbed.md) for the full plan and runbook.

## Cost

~$26/mo while running (mostly the ALB at $16). Tear down with `terraform destroy` after M7 passes.

## Required GitHub repo secrets

Set on `optimis-labs/optimis`:

- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` — IAM user with permission to manage the testbed resources in account `160631388992`. Suggested inline policy (scoped to testbed via tag conditions):

  ```json
  {
    "Version": "2012-10-17",
    "Statement": [
      {
        "Effect": "Allow",
        "Action": [
          "ecs:*", "ec2:*Describe*", "ec2:CreateSecurityGroup", "ec2:*SecurityGroup*",
          "elasticloadbalancing:*", "iam:*Role*", "iam:*RolePolicy*", "iam:PassRole",
          "iam:CreatePolicy", "iam:DeletePolicy", "iam:GetPolicy"
        ],
        "Resource": "*"
      }
    ]
  }
  ```
  Tighter scope (tag-based conditions) is good practice but not required for a smoke test.

- `OPTIMIS_API_KEY` — value of `API_KEY` env var on Vercel.

## AWS console prerequisites (do BEFORE first deploy)

1. **Cost Allocation Tags** → activate `optimis:commit_sha`, `optimis:service`, `optimis:created_by_commit`, `optimis:last_modified_by_commit`, `optimis:environment`, `optimis:env`. Tags only appear as activatable after they exist on a resource — so the order is: deploy → activate → wait for next CUR cycle.
2. **Split Cost Allocation Data** → enable for ECS in Billing console. Required for Bucket B (per-task hourly attribution). Adds modest cost (a few $/mo for low-volume).

## Local plan

```bash
cd testbed
terraform init
terraform plan -var optimis_commit_sha=local-test
```

## Tear-down

```bash
cd testbed
terraform destroy -auto-approve -var optimis_commit_sha=teardown
```
