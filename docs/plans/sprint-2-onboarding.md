# Sprint 2 — Customer Onboarding

**Status:** stub. Flesh out after Sprint 1 ships.
**Prereq:** [sprint-1-demo.md](sprint-1-demo.md) complete, demo landed.

This sprint takes Optimis from "works for Acme with hard-coded creds" to "a new customer can connect their AWS account and see their own data."

---

## Scope

Everything in [attribution-engine.md](attribution-engine.md) deferred out of Sprint 1 that's required to onboard customer #1:

- **CloudFormation one-click stack** at `aws/optimis-connection.cfn.yml` — creates cross-account IAM role with least-privilege `s3:GetObject` on CUR bucket + `cur:DescribeReportDefinitions`.
- **`POST /v1/aws-accounts`** and **`POST /v1/aws-accounts/{id}/test`** — connects a new account, tests role assumption + S3 access, returns green/red.
- **`/dashboard/aws-accounts` UI** — onboarding page with one-click CloudFormation link, shows ingest status, last CUR file ingested, Split Cost Allocation state, Cost Allocation Tag activation checklist.
- **IAM least-privilege lockdown** — replace the Sprint 1 over-scoped creds with the cross-account role flow.
- **Slack digest** — weekly summary webhook per [attribution-engine.md §4.7](attribution-engine.md).

---

## Out of scope (still)

- Multi-account / AWS Organizations billing consolidation
- Non-Terraform IaC (CDK, Pulumi, CloudFormation-plan parsing)
- Lambda, EKS, ECS-on-EC2 attribution
- Dual-track / live CloudWatch estimation
- Decorator SDK for function-level labeling

---

## Open questions to resolve before starting

- Who is customer #1? Decide before writing the onboarding UX copy.
- Does customer #1 have Split Cost Allocation Data enabled? If not, Bucket B degrades to `deploy_window_single/multiple` and we should document that clearly.
- Cost-allocation-tag activation is forward-only — onboarding must make this loud.

---

Flesh out with detailed milestone breakdown once Sprint 1 lands.
