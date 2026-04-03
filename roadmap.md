# Roadmap

Phased plan. Each phase builds on the previous. No phase is skippable.

## Phase 1: Attribution Foundation

The data layer. Nothing else works without this.

- [ ] AWS CUR ingestion pipeline (S3 → query layer → CostRecords)
- [ ] Service registry (define services, map to repo paths + AWS tags)
- [ ] Onboarding wizard (connect AWS credentials, map services, verify data flows)
- [ ] Dashboard v1: cost-by-service breakdown, time-series trends
- [ ] Commit → service mapping (analyze git history, link commits to services via repo path patterns)
- [ ] Dashboard1 v1.1: commit attribution view (click a cost spike → see which commits caused it)

**Exit criteria:** A user can connect their AWS account, define services, and see cost-by-service with commit attribution in the dashboard.

## Phase 2: Pre-Deployment Estimation

The CI/CD integration. This is where daily engagement starts.

- [ ] GitHub Actions integration (analyze PR diffs, map to services)
- [ ] Cost delta estimation (historical unit cost × projected usage change)
- [ ] PR comment with cost impact summary (per-service breakdown, total delta)
- [ ] Cost regression gate (configurable threshold, block merge on exceed)
- [ ] GitLab CI integration (same as above, different platform)
- [ ] Dashboard: PR cost impact log (history of all estimated deltas)

**Exit criteria:** Engineers see cost impact on every PR. PRs that exceed a threshold are blocked. All estimates are grounded in real billing data from Phase 1.

## Phase 3: Expansion

Growth features. Only after Phase 1+2 are validated.

- [ ] GCP support (Billing Export → BigQuery ingestion)
- [ ] Azure support (Cost Management API ingestion)
- [ ] IDE extension (VSCode — pre-push cost estimates using the same estimation API)
- [ ] Slack/Teams alerts (budget threshold notifications)
- [ ] Team-level cost dashboards (aggregate by team across services)
- [ ] Historical attribution (backfill cost attribution for commits before CostCast was installed)
- [ ] Custom cost models (let teams override default estimation logic)

## What's Explicitly Out

These were considered and rejected (for now):

- **Function-level cost attribution** — see [ADR-001](docs/decisions/001-service-level-tagging.md)
- **Multi-cloud from day one** — see [ADR-003](docs/decisions/003-aws-first.md)
- **Jenkins/CircleCI support** — GitHub Actions and GitLab CI cover the majority
- **Retrospective analysis of pre-install commits** — requires re-processing billing data without service mappings; deferred to Phase 3
- **AI workload-specific features** — surfaced in interviews as an amplifier of cost problems, but not a differentiated product direction
