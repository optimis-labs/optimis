# M7 — Attribution Testbed (Bucket A validation)

**Phase 1 of [path-to-done.md](path-to-done.md).** First-time end-to-end validation of Bucket A (`iac_create`, HIGH confidence) on real AWS CUR data using `optimis-labs/acme-demo` as the testbed.

**Status:** awaiting CUR delivery as of 2026-04-25 22:00 UTC.

---

## Pass criterion

≥1 row in `commit_attributions` where:
- `method = 'iac_create'`
- `confidence = 'HIGH'`
- `commit_sha` matches a recent `optimis-labs/acme-demo` commit
- `cost_delta_usd > 0`

---

## State

**Wired:**
- `acme-demo/stacks/acme_store.py` applies `optimis:commit_sha`, `optimis:service`, `optimis:last_modified_by_commit`, `optimis:environment` tags via stack-level + per-resource `Tags.of(...)`.
- `acme-demo/.github/workflows/deploy.yml` passes `--context commit_sha=${{ github.sha }}` to `cdk deploy`, runs `scripts/record_deploy.py` after.
- `record_deploy.py` POSTs DeployManifest to `https://optimis-labs.vercel.app/api/v1/ingest/deploy`. Auto-creates missing service rows server-side (fixed 2026-04-25, commit `48e325a` on optimis main).
- GitHub secrets on `optimis-labs/acme-demo`: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `OPTIMIS_API_KEY` — set.
- `connected_repos` row id=74 for `optimis-labs/acme-demo` (org `4eb37292-a2d4-4b24-ad53-8e27adedd2e3`).
- Cost allocation tags activated in AWS Billing console (2026-04-25 19:00 UTC): `optimis:commit_sha`, `optimis:service`, `optimis:last_modified_by_commit`, `optimis:environment`.

**Last successful tagged deploy:** workflow run 24941652276, deploy_id `2e368e26-5532-4575-857e-2e886d9170aa`, 13 resources tagged.

**API Gateway:** `https://ho0tadix0f.execute-api.us-east-1.amazonaws.com`

---

## Execution

See [`/Users/bensinek/Documents/Coding/optimis-labs/next.md`](../../../next.md). That file is the lean checklist; this file is the reference for what M7 means and what was already built.

---

## Common failure modes (and fixes)

| Symptom | Likely cause | Fix |
|---|---|---|
| `record_deploy` returns 404 | `connected_repos` row missing | Re-insert via the snippet in next.md |
| `record_deploy` returns 401 | `OPTIMIS_API_KEY` GH secret ≠ Vercel `API_KEY` env | Sync via Carl's friend's Vercel project |
| CUR has no tagged rows after 24h | Tags activated AFTER deploy | Re-trigger workflow to "touch" resources, wait again |
| Tagged CUR rows present but no `commit_attributions` | Hourly delta below `MIN_DELTA_USD = 1.0` | Lower threshold in `attribution.py` for debugging |
| `commit_attributions` rows exist but `method = 'deploy_window_single'` MEDIUM | `resource_was_created_in_window` returned False — resources existed in CUR before deploy | Acceptable MEDIUM outcome, OR `cdk destroy` + redeploy for clean Bucket A (ask Carl first) |

---

## What this phase does NOT validate

- Bucket B (`split_cost_allocation` HIGH) — needs ECS Fargate. Covered by [path-to-done.md](path-to-done.md) Phase 2.
- Customer self-onboarding — Sprint 2.
- PR estimation gate — Phase 4 W1.
