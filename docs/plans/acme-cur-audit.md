# Acme CUR Audit — 2026-04-24

**Source:** `acme-cur-Manifest.json` + `acme-cur-00001.csv.gz` dated 2026-04-01 → 2026-04-24
**Purpose:** document the actual shape of Acme's CUR so sprint plans reflect reality, not assumptions.

---

## Status snapshot (updated 2026-04-24)

Since the initial audit, Acme's AWS-side setup has been upgraded. Current state:

| Item | Status | Location |
|---|---|---|
| **Legacy CUR 1.0** (CSV.gz) — the original audit target | Still running, kept for fallback | `s3://acme-store-cur/cur/acme-cur/` |
| **CUR 2.0 export `acme-cur-v2`** (Parquet) created with resource IDs + split cost columns | ✅ Created, first file expected within ~24h | `s3://acme-store-cur/cur2/acme-cur-v2/data/` |
| Resource IDs in export | ✅ Included in CUR 2.0 |  |
| Split Cost Allocation columns in export | ✅ Included in CUR 2.0 |  |
| **Split Cost Allocation Data at account level** (ECS + EKS with Resource-requests allocation) | ✅ Enabled |  |
| **Bootstrap tags applied** to `acme-store-cur` bucket (`optimis:commit_sha`, `optimis:service`, `optimis:created_by_commit`, `optimis:last_modified_by_commit`, `optimis:environment`, each with value `bootstrap`) | ✅ Applied 2026-04-24 |  |
| **Cost allocation tags activation** | ⏳ Pending ~24h for tag index propagation | Billing → Cost allocation tags → User-defined → Activate on 2026-04-25+ |
| Caller-identity / IAM-principal column | ❌ Not included (Bedrock-only, not relevant) |  |

**Target for Optimis ingestion going forward:** CUR 2.0 at `s3://acme-store-cur/cur2/acme-cur-v2/data/` once first file lands. Sprint 1 M4 implementation targets this prefix; Sprint 1 demo itself is seed-driven and does not depend on the new CUR flowing by demo day.

**Sections below (Known facts → Implications for Sprint 1/2) were written before the CUR 2.0 upgrade and are preserved as the pre-upgrade baseline.** Updated status above supersedes them where they conflict.

---

## Known facts

| Field | Value |
|---|---|
| AWS account | `160631388992` |
| S3 bucket | `acme-store-cur` |
| Report prefix | `cur/acme-cur/` |
| Billing period covered | 2026-04-01 → 2026-04-30 (current file: Apr 1 → Apr 24) |
| Report format | **CSV** |
| Compression | **GZIP** |
| Column naming | CUR 1.0 slash-path (e.g. `lineItem/UsageStartDate`) |
| Row count so far | ~548 over ~3.5 weeks (quiet account) |
| Content type | `text/csv` |

---

## What's present

Standard CUR 1.0 core columns:

- `identity/LineItemId`, `identity/TimeInterval`
- `bill/*` (invoice, billing period, payer account)
- `lineItem/UsageAccountId`, `lineItem/LineItemType`, `lineItem/UsageStartDate`, `lineItem/UsageEndDate`, `lineItem/ProductCode`, `lineItem/UsageType`, `lineItem/Operation`, `lineItem/AvailabilityZone`, `lineItem/UsageAmount`, `lineItem/UnblendedRate`, `lineItem/UnblendedCost`, `lineItem/BlendedRate`, `lineItem/BlendedCost`, `lineItem/LineItemDescription`
- Full `product/*` metadata (instance type, region, family, memory, vCPU etc.)
- `pricing/*` (RateCode, publicOnDemandCost, term, unit)
- `reservation/*` + `savingsPlan/*` columns

Sufficient for **service-level cost aggregation** (what does EC2 cost per day? RDS per day? etc.).

---

## What's missing (blockers for commit-level attribution)

### 1. `lineItem/ResourceId` — NOT PRESENT

Required for every attribution path in [attribution-engine.md §4.4](attribution-engine.md). Without it, the engine cannot group cost by resource, which is the first step of the algorithm.

**Fix:** AWS Billing console → Cost & Usage Reports → `acme-cur` → Edit → check **"Include resource IDs"**. Takes effect on next CUR delivery (~24h). Forward-only, no backfill.

### 2. User cost allocation tag columns (`resourceTags/user:*`) — NOT PRESENT

The plan relies on these columns to surface `optimis:commit_sha`, `optimis:service`, etc. for Bucket A and Bucket B attribution. None exist in Acme's CUR.

Two conditions must both be met for user-tag columns to appear:
- (a) Tags are actively applied to AWS resources (by our GH Action record mode or Terraform module)
- (b) Those tags are **activated** in Billing console → Cost Allocation Tags

Currently neither is true.

**Fix:**
1. Billing → Cost Allocation Tags → activate: `optimis:commit_sha`, `optimis:service`, `optimis:created_by_commit`, `optimis:last_modified_by_commit`, `optimis:environment`. Instant, forward-only.
2. Once Sprint 1 M2 ships GH Action record mode, tags start landing on Acme resources.

### 3. Split Cost Allocation Data columns (`splitLineItem/*`) — NOT PRESENT

Path 1 of the attribution engine (`method=split_cost_allocation`, HIGH confidence) requires these. Without them, Bucket B is capped at MEDIUM confidence via `deploy_window_single` / LOW via `deploy_window_multiple`.

**Fix:** Billing → Split Cost Allocation Data → enable for ECS. Takes ~24h to appear in CUR once ECS tasks run.

### 4. CUR format is CSV.gz, plan assumes Parquet

Not a blocker but the SQL in [attribution-engine.md §4.3](attribution-engine.md) needs to be updated:

- `read_parquet(...)` → `read_csv_auto(...)` (DuckDB handles both)
- Column references need quoted identifiers because of the `/` separator: `"lineItem/UsageStartDate"` not `line_item_usage_start_date`

DuckDB's `httpfs` extension handles gzipped CSV from S3 natively. No new dependency needed.

---

## Viable attribution paths with CURRENT Acme CUR

**None of the commit-level paths work** against current Acme CUR until ResourceId + tags are enabled. The only usable output today is:

- Total daily spend
- Spend by `ProductCode` (service-level rollup)
- Spend by `UsageType`
- Spend by region / AZ

That's coarser than the dashboard requires.

---

## Viable attribution paths AFTER enabling all three enhancements

Going forward (new data only, not backfillable):

| Path | Requires | Confidence |
|---|---|---|
| `iac_create` (Bucket A) | ResourceId + tags active | HIGH |
| `split_cost_allocation` (Bucket B) | ResourceId + tags + Split Cost enabled | HIGH |
| `deploy_window_single` (Bucket B fallback) | ResourceId + `deploys` table populated | MEDIUM |
| `deploy_window_multiple` (Bucket B ambiguous) | ResourceId + multiple deploys/hr | LOW |
| `organic` (Bucket C) | ResourceId (for per-resource delta) | N/A |

---

## Implications for Sprint 1 demo

1. **Seed data is the demo.** Not a fallback — the primary. Narrative, confidence badges, three buckets, the "bad commit" all live in seed.
2. **Real CUR ingestion still ships in Sprint 1** but as a service-level feed — total spend + per-service breakdown. Demo line: "and this is live from Acme's real bill, updating hourly." Credibility, not the story.
3. **Do not attempt to derive commit attributions from Acme's historical CUR.** It's impossible. Don't pretend otherwise on the demo.
4. Enable the three CUR enhancements **today** so by the time Sprint 2 starts, there's ~1 week of real commit-attributable data accumulating.

---

## Implications for Sprint 2

- Onboarding wizard must enforce all three enhancements as part of account connection — connection-test should fail loudly if ResourceId / user tags / Split Cost are not configured.
- Document the "forward-only" nature of CUR enrichment prominently in onboarding. First-customer expectation: "accurate attribution starts 24h after setup, backfill of older commits is not possible."

---

## What Carl needs to do in AWS console today (3 clicks, ~3 minutes, free)

1. Billing → Cost & Usage Reports → `acme-cur` → Edit → check **Include resource IDs**.
2. Billing → Cost Allocation Tags → User-defined → activate the five `optimis:*` tags.
3. Billing → Split Cost Allocation Data → enable for ECS.

After ~24h, next CUR delivery will have ResourceId + (eventually, once resources are tagged) commit SHA columns + Split Cost columns.
