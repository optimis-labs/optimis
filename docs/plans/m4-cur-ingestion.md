# M4 — CUR Ingestion Pipeline

**Status:** ready to execute once Carl provides IAM access + tag activation is done
**Depends on:** M1–M3 shipped (done); cost allocation tags activated in AWS console (~2026-04-25)
**Owner:** executing Claude session
**Outcome:** daily cron pulls Acme CUR 2.0 from S3 → writes `resource_costs` + rolls up to `cost_records` → triggers attribution engine → dashboard shows real AWS spend and (once commits with Optimis tags land) real commit-level attribution.

This is the sub-plan that turns the Sprint 1 demo into a live AWS-backed product. After M4, the only thing separating Acme from production is onboarding polish (Sprint 2).

---

## 🚦 START HERE — what Carl does tomorrow (2026-04-25+)

Pick up in this order. All 4 steps are yours; after step 4 Claude takes over.

### Step 1 — Activate cost allocation tags (1 min, AWS Billing Console)

1. Open https://console.aws.amazon.com/billing/home#/tags
2. **User-defined cost allocation tags** tab
3. Confirm these 5 tag keys appear with **Status: Inactive**:
   - `optimis:commit_sha`
   - `optimis:service`
   - `optimis:created_by_commit`
   - `optimis:last_modified_by_commit`
   - `optimis:environment`
4. Check all 5 boxes → click **Activate** (button top-right)
5. Status should flip to green **Active**. Done.

**If they don't appear yet:** AWS's tag indexer hasn't discovered them. Wait another 12–24h, refresh the page, try again. Tags were first applied on 2026-04-24 (bucket bootstrap) — worst case they show up on 2026-04-26.

### Step 2 — Create the IAM user (5 min, AWS IAM Console)

Full clicks + policy JSON in §2.1 below. TL;DR:

1. IAM → Users → **Create user** → name `optimis-cur-reader`
2. Attach a policy named `OptimisCurRead` containing the JSON in §2.1
3. Security credentials → Create access key → "Application running outside AWS"
4. Save the **Access key ID** and **Secret access key**

### Step 3 — Paste keys into `api/.env` (1 min)

Open `api/.env` and add at the bottom:

```
OPTIMIS_ACME_AWS_ACCESS_KEY_ID=AKIA…
OPTIMIS_ACME_AWS_SECRET_ACCESS_KEY=…
OPTIMIS_ACME_AWS_REGION=us-east-1
```

### Step 4 — Tell Claude to run M4

Start a new Claude session, point it at this doc (`docs/plans/m4-cur-ingestion.md`),
and say **"execute M4"**.

**For the executing Claude session:** after M4.6 live verification is green,
**delete `NEXT.md` at the repo root** — it was a one-session handoff and
will rot if left. Report done only after that file is gone.

Claude will:

- Connect the AWS account in the DB (M4.1)
- Build the DuckDB ingester (M4.2)
- Add the HTTP cron entrypoint (M4.3)
- Configure Vercel daily cron (M4.4)
- Write tests (M4.5)
- Do a live verification run against your Supabase (M4.6)

Estimated time: 3–4 hours with Claude running the code, minus whatever's
waiting on your "approve" on destructive-ish actions (first live ingest,
cron config).

**After M4 ships:**
- Real AWS spend totals appear on `/dashboard` within a day
- Bucket C (organic) attribution starts populating on `/spend`
- Bucket A/B attribution stays empty until you push a commit through the
  Optimis GitHub Action on a repo that actually deploys AWS resources.
  That's Sprint 2 (onboarding) territory.

---

---

## 1. What the pipeline does, end to end

```
┌─ Acme's AWS account (160631388992) ─────────────────────────────────┐
│                                                                     │
│  ECS/RDS/S3 accrue cost → CUR 2.0 Parquet written daily to:         │
│      s3://acme-store-cur/cur2/acme-cur-v2/data/                     │
│                                                                     │
│  Resources tagged with optimis:commit_sha when the GH Action runs   │
│  Split Cost Allocation Data enabled → per-ECS-task cost split       │
└─────────────────────────────────────────────────────────────────────┘
                              ↓ (IAM: role assumption OR access keys)
┌─ Optimis API (Vercel) ──────────────────────────────────────────────┐
│                                                                     │
│  Vercel Cron fires once per day → POST /v1/ingest/cur/run           │
│  Route iterates connected_aws_accounts rows                         │
│  For each account:                                                  │
│    1. Assume role (or use keys)                                     │
│    2. DuckDB + httpfs → read_parquet(s3://…/*.parquet)              │
│    3. Filter to Usage lines in last 72h (restatement window)        │
│    4. Upsert into resource_costs (composite PK keeps it idempotent) │
│    5. Roll totals into cost_records for overview continuity         │
│    6. Advance last_ingest_cursor                                    │
│    7. Run attribution engine (M5) on the ingested window            │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
                              ↓
               Supabase: resource_costs, commit_attributions
                              ↓
                       /dashboard and /spend
```

---

## 2. What Carl needs to provide (blocks build start)

### 2.1 IAM access to Acme's AWS account

Carl does NOT have IAM users set up yet — only root. **Do not use root credentials** for Optimis. AWS explicitly warns: root-key compromise = full account takeover.

**Create one IAM user scoped to CUR read-only, then hand me the keys.**

**Console steps (5 minutes):**

1. Sign in to AWS Console with root.
2. IAM → **Users** → **Create user** → name: `optimis-cur-reader`.
3. Skip "Provide user access to the AWS Management Console" — this user is API-only.
4. **Attach policies directly** → **Create policy** → JSON tab → paste:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "ReadAcmeCur",
         "Effect": "Allow",
         "Action": [
           "s3:GetObject",
           "s3:ListBucket"
         ],
         "Resource": [
           "arn:aws:s3:::acme-store-cur",
           "arn:aws:s3:::acme-store-cur/*"
         ]
       }
     ]
   }
   ```

5. Name the policy `OptimisCurRead`, save.
6. Back on the user: attach `OptimisCurRead`. Create user.
7. On the newly-created user → **Security credentials** tab → **Create access key** → choose "Application running outside AWS" → **Create access key**.
8. Save the **Access key ID** and **Secret access key** somewhere safe (won't be shown again).

**What Carl pastes into `api/.env`:**

```
OPTIMIS_ACME_AWS_ACCESS_KEY_ID=AKIA…
OPTIMIS_ACME_AWS_SECRET_ACCESS_KEY=…
OPTIMIS_ACME_AWS_REGION=us-east-1
```

And tells me which regions Acme uses (default: `us-east-1`).

**Future upgrade path (Sprint 2+):** swap the user for a cross-account IAM role with a trust policy. Cleaner for multi-customer. Not needed for Sprint 1 — we only ingest Carl's own account.

### 2.2 Cost-allocation tags activated

From `acme-cur-audit.md`: activation scheduled for 2026-04-25+. Carl does this in Billing console → Cost allocation tags → User-defined → activate these 5:

- `optimis:commit_sha`
- `optimis:service`
- `optimis:created_by_commit`
- `optimis:last_modified_by_commit`
- `optimis:environment`

Until activation lands in CUR (~24h later), tag columns are absent — Path 1 (split_cost_allocation) and Bucket A attribution stay dark. Ingestion still works, just without commit provenance.

### 2.3 First deploy through the GH Action

The cron is idempotent and useful from day 1, but real commit attribution needs:

1. Tags activated (§2.2).
2. At least one `git push` through the Action in `record` mode, applying Optimis tags to live resources.
3. Another ~24h for CUR to include those rows.

So the earliest real Bucket A attribution surfaces is **~2 days after tag activation**.

---

## 3. Milestones

### M4.1 — Connect Acme's AWS account in the DB  (30 min)

Write a one-shot script `api/scripts/connect_acme_aws.py`:

- Upserts one row in `connected_aws_accounts`:
  - `aws_account_id = "160631388992"`
  - `cur_bucket = "acme-store-cur"`
  - `cur_prefix = "cur2/acme-cur-v2/data/"`
  - `cur_format = "parquet"`
  - `regions = ["us-east-1"]`
  - `split_cost_allocation_enabled = true`
  - `status = "active"`
  - Scoped to `org_acme_demo` (Sprint 1) — later scopes to Carl's real org once he joins that org.

Run once: `uv run python scripts/connect_acme_aws.py`.

### M4.2 — DuckDB-based ingester  (2h)

File: `api/app/services/cur_ingest.py`

Responsibilities:

1. Accept a `ConnectedAwsAccount` row (bucket, prefix, cursor).
2. Use `duckdb` with `httpfs` extension, configure AWS credentials from env vars.
3. Query:

   ```sql
   SELECT
     line_item_usage_start_date::TIMESTAMPTZ       AS hour,
     line_item_product_code                        AS service_code,
     line_item_resource_id                         AS resource_id,
     line_item_usage_type                          AS usage_type,
     line_item_unblended_cost                      AS cost_usd,
     line_item_usage_amount                        AS usage_qty,
     resource_tags_user_optimis_commit_sha         AS commit_sha,
     resource_tags_user_optimis_service            AS service_tag,
     split_line_item_split_cost                    AS split_cost_usd,
     split_line_item_resource_id                   AS split_resource_id,
     product_region                                AS region
   FROM read_parquet('s3://acme-store-cur/cur2/acme-cur-v2/data/**/*.parquet')
   WHERE line_item_usage_start_date >= ?
     AND line_item_line_item_type IN ('Usage','SavingsPlanCoveredUsage','DiscountedUsage')
     AND line_item_resource_id IS NOT NULL
   ```

   Cursor `?` = `max(last_ingest_cursor - 72h, start_of_month)` for restatement.

4. Bulk-upsert into `resource_costs` keyed on `(account_id, region, resource_id, hour, usage_type)`. Composite PK handles idempotency — re-running on overlapping windows does no damage.

5. Roll up into `cost_records`:
   - Map `service_code` (`AmazonEC2`, `AmazonRDS`, etc.) → resource_type label.
   - Aggregate by `(service_id, date, resource_type)` and upsert.
   - Service mapping: if `service_tag` is set, use that; else leave `service_id = NULL` (rolls up under a generic "unattributed" bucket).

6. Return `{ingested_rows, cursor_advanced_to, window_start, window_end}`.

7. **If CUR 2.0 Parquet returns zero files**, fall back to CUR 1.0 CSV.gz reader at `cur/acme-cur/` with `read_csv_auto(...)` + slash-path quoted columns. Same idempotent upsert to `resource_costs`. Legacy CUR lacks `resource_id` — use `SERVICE_ROLLUP:<svc>:<usage_type>` as the synthetic key so it still renders in totals but never feeds attribution.

### M4.3 — HTTP entrypoint for the cron  (30 min)

File: `api/app/routes/ingest.py` — add:

```python
@router.post("/ingest/cur/run")
def run_cur_ingest(
    account_id: str | None = Query(None),
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    """Called by Vercel cron. Iterates connected_aws_accounts, runs ingest
    on each, triggers attribution engine on the ingested window."""
```

- Iterates `connected_aws_accounts` where `status = 'active'`.
- Calls `cur_ingest.ingest(account)` per account.
- Calls `attribution.attribute_window(account_id, window_start, window_end)` on the ingested window.
- Returns summary JSON: per-account rows ingested, attribution rows written.

### M4.4 — Vercel cron config  (15 min)

Add/edit `vercel.json` at repo root:

```json
{
  "crons": [
    {
      "path": "/api/cron/ingest-cur",
      "schedule": "0 8 * * *"
    }
  ]
}
```

Cron fires daily at 08:00 UTC (after AWS's typical CUR refresh). The path points at a tiny Next.js route handler (`web/app/api/cron/ingest-cur/route.ts`) that forwards the request to the FastAPI `/v1/ingest/cur/run` with the API key header. This avoids giving Vercel cron the raw Optimis API key via env — cron only needs a Vercel-internal header (Vercel sets `Authorization: Bearer <CRON_SECRET>` when it fires, and we verify it before forwarding).

### M4.5 — Tests  (1h)

`api/tests/test_cur_ingest.py`:

- Mocks DuckDB with a fixture Parquet file (tiny, ~10 rows) containing a mix of:
  - Usage lines with and without tags
  - A Split Cost Allocation row
  - A restatement row (same hour, different cost) — asserts latest value wins
- Asserts `resource_costs` rows written match fixture, `last_ingest_cursor` advances.
- Asserts idempotency: second run over same window inserts/updates zero net-new rows.

`api/tests/test_ingest_cur_route.py`:

- Stub ingest service, assert route calls it per active account and triggers attribution.

### M4.6 — Verification (live, 15 min)

After deploy:

1. Manually hit `POST /v1/ingest/cur/run` with the API key from `.env`.
2. Query `select count(*), sum(cost_usd) from resource_costs where account_id = '160631388992';` in Supabase.
3. Cross-check the total against the CUR file's `sum(line_item_unblended_cost)` in DuckDB locally.
4. Open `/dashboard` — should now show real per-service spend. Open `/spend` — until commit tags flow, the ranked table stays empty (organic-only).

---

## 4. Package dependencies

Add to `api/pyproject.toml`:

```toml
"duckdb>=1.1.0",
"boto3>=1.34.0",  # only needed if we do IAM role assumption — boto3 creates STS clients
```

DuckDB's `httpfs` extension is bundled; it just needs AWS credentials from env. Configure via:

```python
con.execute("SET s3_access_key_id = ?", [settings.optimis_acme_aws_access_key_id])
con.execute("SET s3_secret_access_key = ?", [settings.optimis_acme_aws_secret_access_key])
con.execute("SET s3_region = ?", [settings.optimis_acme_aws_region])
```

---

## 5. What "fully functional" looks like after M4

| Feature | Works day-1 (post-M4) | Needs more |
|---|---|---|
| Real AWS spend totals on `/dashboard` | ✅ | — |
| Bucket C (organic) attribution on `/spend` | ✅ | — |
| Bucket A (IaC) attribution | ❌ | Tag activation + first push through Action |
| Bucket B (code-change) attribution | ❌ | Tag activation + Split Cost Allocation catching tagged ECS tasks |
| Acme demo narrative (org_acme_demo) | ✅ (already) | — |
| Onboarding other customers | ❌ | Sprint 2 (CloudFormation one-click) |

---

## 6. Escalation / stop rules

- Ingestion fails with AWS 403 / AccessDenied → stop, paste exact error to Carl. Do NOT guess IAM policy changes; the user is more qualified to unblock.
- DuckDB OOMs on Vercel (current limit: 3GB) → flag and split the Parquet read into monthly chunks.
- CUR 2.0 at `cur2/acme-cur-v2/data/` returns zero files after 48h post-creation → fall back to legacy CUR 1.0 reader, tell Carl.
- Fetched CUR rows have `line_item_resource_id IS NULL` universally (meaning resource IDs weren't actually enabled) → fall back to service-level rollup, flag Carl.

---

## 7. Carl's checklist before I start

- [ ] Confirm AWS tag activation done in Billing console (after 2026-04-25, per `acme-cur-audit.md`).
- [ ] Create IAM user `optimis-cur-reader` per §2.1, attach `OptimisCurRead` policy.
- [ ] Paste access key ID + secret + region into `api/.env`.
- [ ] Tell me the list of regions Acme uses (default `["us-east-1"]`).
- [ ] Give the "go" — I'll execute M4.1 → M4.6 in one pass, then we run the manual verification together.

After M4 lands, Sprint 1 is fully done. Only remaining work before a real customer onboards is Sprint 2 (CloudFormation one-click, IAM role template, Slack digest).
