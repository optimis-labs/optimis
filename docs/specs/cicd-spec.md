# CI/CD Integration Spec

The core engine. Analyzes commits, maps to services, estimates cost delta, posts to PRs, enforces gates.

## What It Does

On every PR opened against main/production:

1. **Parse the diff** — identify changed files
2. **Map files to services** — using service registry repo path patterns
3. **Classify changes** — infra (IaC/Terraform), application code, config, mixed
4. **Estimate cost delta** — using historical billing data from the attribution layer
5. **Post PR comment** — structured cost impact summary
6. **Run regression gate** — pass/fail CI check based on configurable threshold

## PR Comment Format

```
## CostCast: Cost Impact Summary

| Service | Change Type | Estimated Delta | Confidence |
|---------|------------|-----------------|------------|
| auth-service | application | +$142/month | high |
| payment-api | infra | +$890/month | high |
| media-pipeline | application | -$23/month | medium |

**Total estimated impact: +$1,009/month**

Based on last 30 days of billing data at current traffic levels.

🟢 Below regression threshold (10%). Merge allowed.
```

## Regression Gate

A CI check (pass/fail) that evaluates whether the PR's cost impact exceeds a team-configured threshold.

**Configuration (per-repo or per-service):**
```yaml
# .costcast.yml in repo root
regression_gate:
  enabled: true
  threshold_type: percentage  # or "absolute"
  threshold_value: 10         # 10% increase blocks merge
  exclude_services: []        # services exempt from gating
  notify_on_fail: ["#platform-costs"]  # Slack channel (Phase 3)
```

**Gate behavior:**
- Below threshold → green check, merge allowed
- Above threshold → red check, merge blocked, PR comment explains why
- Override: authorized users can dismiss the gate (logged for audit)

## Estimation Logic

The delta computation for each service touched by a PR:

```
For each service S touched by the diff:
  1. Get current_unit_cost = S.cost_last_30d / S.usage_last_30d
  2. Analyze the diff to determine impact_type:
     - New API call added → estimate additional calls/day from traffic data
     - Database query pattern changed → estimate query volume change
     - New infra resource → look up on-demand pricing
     - Config change (instance size, scaling params) → compute new vs. old cost
  3. estimated_delta = current_unit_cost × projected_usage_change
  4. confidence = f(billing_history_days, traffic_stability, change_type)
```

**What "analyze the diff" means concretely:**

For **infra changes** (Terraform, CloudFormation): parse resource definitions, diff old vs. new, compute cost from AWS pricing. This is similar to what Infracost does but using actual billing data as baseline.

For **application code changes**: this is the harder problem. Phase 2 MVP approach:
- Detect new HTTP/API calls added (regex/AST on common patterns)
- Detect new database queries or ORM calls
- Detect loop/batch size changes
- Estimate volume using service's current request rate from billing data
- Flag but don't estimate changes we can't classify (low confidence)

We do NOT need to understand the full runtime behavior of the code. We need to detect *categories of changes* that have cost implications and estimate their volume at current scale.

## Deployment Architecture

**Recommended for MVP: Hybrid (GitHub Action → CostCast API)**

```
Developer opens PR
       │
       ▼
GitHub Action triggers
       │
       ▼
Lightweight Action:
  - Computes diff
  - Sends diff + repo metadata to CostCast API
       │
       ▼
CostCast API:
  - Maps files to services (from service registry)
  - Fetches billing data for affected services
  - Runs estimation logic
  - Returns cost impact summary
       │
       ▼
GitHub Action:
  - Posts PR comment
  - Sets CI check status (pass/fail)
```

**Why hybrid:**
- Minimal config for the user (add a GitHub Action, provide an API key)
- Heavy computation (billing queries, estimation) runs on our infra
- We control the estimation logic, can update without users re-deploying
- API key scoped to the org — no AWS credentials in CI environment

## Platforms

**MVP:** GitHub Actions, GitLab CI
**Post-MVP:** Jenkins, CircleCI, Bitbucket Pipelines

## Open Questions

- [ ] How do we handle monorepos where many services live in one repo? (Service registry path patterns should handle this, but needs testing)
- [ ] What's the latency budget? PR comment should appear within 30-60 seconds of PR open.
- [ ] How do we handle the first PR for a new service with no billing history? (Low confidence estimate using AWS rate cards as fallback?)
- [ ] Should the gate be opt-in per repo or on by default? (Opt-in — forcing gates on adoption is an anti-pattern)
