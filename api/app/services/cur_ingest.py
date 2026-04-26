"""M4.2 — DuckDB-backed CUR 2.0 ingester.

Reads CUR 2.0 Parquet from S3 with DuckDB+httpfs, upserts hourly resource cost
rows into `resource_costs`, rolls per-day per-service totals into `cost_records`,
advances the per-account cursor.

CUR 1.0 CSV fallback kicks in if the Parquet glob returns zero files.

Idempotency: `resource_costs` has a composite PK on
(account_id, region, resource_id, hour, usage_type). Re-ingest of overlapping
windows updates rather than duplicates.

Restatement window: AWS rewrites recently-finalized CUR partitions for ~72h,
so each ingest pulls `max(cursor - 72h, start_of_month)` forward.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

import duckdb
from supabase import Client

from app.config import settings


log = logging.getLogger(__name__)

RESTATEMENT_WINDOW = timedelta(hours=72)
INSERT_CHUNK = 500
DUCKDB_FETCH_CHUNK = 5000

# CUR 2.0 line_item_type values that represent actual usage cost (vs taxes,
# refunds, credits, etc.). These are what we attribute against.
USAGE_LINE_ITEM_TYPES = ("Usage", "SavingsPlanCoveredUsage", "DiscountedUsage")

# Optimis tag keys inside the resource_tags MAP. CUR 2.0 stores user-defined
# tags as a single MAP(VARCHAR, VARCHAR) column called `resource_tags`. Keys
# are prefixed `user_` and AWS sanitizes ":" to "_", so the tag `optimis:commit_sha`
# becomes the map key `user_optimis_commit_sha`.
TAG_COMMIT_KEY = "user_optimis_commit_sha"
TAG_SERVICE_KEY = "user_optimis_service"


# ---------------------------------------------------------------------------
# DuckDB connection
# ---------------------------------------------------------------------------

def _connect_duckdb() -> duckdb.DuckDBPyConnection:
    """Open an in-memory DuckDB with httpfs + S3 creds wired via secret."""
    con = duckdb.connect(":memory:")
    # Vercel container has a read-only home dir; INSTALL httpfs needs a
    # writable extension cache. /tmp is the only reliably-writable path.
    con.execute("SET home_directory='/tmp'")
    con.execute("SET extension_directory='/tmp/duckdb_extensions'")
    con.execute("INSTALL httpfs")
    con.execute("LOAD httpfs")
    # CREATE SECRET is the supported way to pass S3 creds in DuckDB 1.x —
    # avoids string interpolation gotchas with special chars in keys.
    con.execute(
        "CREATE OR REPLACE SECRET s3_acme (TYPE S3, KEY_ID ?, SECRET ?, REGION ?)",
        [
            settings.optimis_acme_aws_access_key_id,
            settings.optimis_acme_aws_secret_access_key,
            settings.optimis_acme_aws_region,
        ],
    )
    return con


# ---------------------------------------------------------------------------
# Cursor maths
# ---------------------------------------------------------------------------

def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _start_of_month(dt: datetime) -> datetime:
    return dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _parse(dt: str | datetime | None) -> datetime | None:
    if dt is None:
        return None
    if isinstance(dt, datetime):
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return datetime.fromisoformat(dt.replace("Z", "+00:00"))


def _iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def _naive_iso(dt: datetime) -> str:
    """ISO without timezone designator. CUR timestamps are stored as naive
    UTC; we use TIMESTAMP (not TIMESTAMPTZ) to avoid DuckDB's pytz dep."""
    return dt.replace(tzinfo=None).isoformat()


def _compute_window(account: dict, now: datetime) -> tuple[datetime, datetime]:
    """Return (window_start, window_end) for this ingest."""
    cursor = _parse(account.get("last_ingest_cursor"))
    end = now
    if cursor is None:
        start = _start_of_month(now)
    else:
        start = max(cursor - RESTATEMENT_WINDOW, _start_of_month(now))
    return start, end


# ---------------------------------------------------------------------------
# Parquet path (CUR 2.0)
# ---------------------------------------------------------------------------

def _parquet_glob(account: dict) -> str:
    bucket = account["cur_bucket"]
    prefix = account["cur_prefix"].rstrip("/")
    return f"s3://{bucket}/{prefix}/**/*.parquet"


def _csv_glob(account: dict) -> str:
    """CUR 1.0 fallback location. Convention from docs/plans/acme-cur-audit.md:
    legacy CUR lives at cur/<reportname>/ (one level up from cur2/)."""
    bucket = account["cur_bucket"]
    return f"s3://{bucket}/cur/acme-cur/**/*.csv.gz"


def _describe_columns(con: duckdb.DuckDBPyConnection, glob: str,
                      reader: str = "read_parquet") -> set[str]:
    """Return the set of column names available in the CUR Parquet/CSV files.
    Returns empty set if the glob matches zero files."""
    try:
        rows = con.execute(
            f"SELECT column_name FROM (DESCRIBE SELECT * FROM {reader}('{glob}'))"
        ).fetchall()
    except (duckdb.IOException, duckdb.InvalidInputException):
        return set()
    return {r[0] for r in rows}


def _ingest_parquet(con: duckdb.DuckDBPyConnection, account: dict,
                    window_start: datetime, window_end: datetime) -> list[dict]:
    """Run the CUR 2.0 Parquet query and return resource_costs rows."""
    glob = _parquet_glob(account)
    cols = _describe_columns(con, glob)
    if not cols:
        return []

    # CUR 2.0 stores user-defined tags as a MAP column. If the column itself
    # is absent (very old exports), fall back to NULL.
    if "resource_tags" in cols:
        commit_expr = f"resource_tags['{TAG_COMMIT_KEY}']"
        service_expr = f"resource_tags['{TAG_SERVICE_KEY}']"
    else:
        commit_expr = "NULL"
        service_expr = "NULL"
    split_cost_expr = (
        "split_line_item_split_cost"
        if "split_line_item_split_cost" in cols else "NULL"
    )
    # CUR 2.0 calls this `parent_resource_id`; older docs had `resource_id`.
    if "split_line_item_parent_resource_id" in cols:
        split_resource_expr = "split_line_item_parent_resource_id"
    elif "split_line_item_resource_id" in cols:
        split_resource_expr = "split_line_item_resource_id"
    else:
        split_resource_expr = "NULL"
    region_expr = (
        "product_region_code" if "product_region_code" in cols
        else ("product_region" if "product_region" in cols else "NULL")
    )

    types_in = ",".join(f"'{t}'" for t in USAGE_LINE_ITEM_TYPES)
    sql = f"""
    SELECT
      CAST(line_item_usage_start_date AS TIMESTAMP)    AS hour,
      line_item_product_code                           AS service_code,
      line_item_resource_id                            AS resource_id,
      line_item_usage_type                             AS usage_type,
      CAST(line_item_unblended_cost AS DOUBLE)         AS cost_usd,
      CAST(line_item_usage_amount AS DOUBLE)           AS usage_qty,
      {commit_expr}                                    AS commit_sha,
      {service_expr}                                   AS service_tag,
      CAST({split_cost_expr} AS DOUBLE)                AS split_cost_usd,
      {split_resource_expr}                            AS split_resource_id,
      COALESCE({region_expr}, 'global')                AS region
    FROM read_parquet('{glob}')
    WHERE line_item_usage_start_date >= TIMESTAMP '{_naive_iso(window_start)}'
      AND line_item_usage_start_date <  TIMESTAMP '{_naive_iso(window_end)}'
      AND line_item_line_item_type IN ({types_in})
      AND line_item_resource_id IS NOT NULL
      AND line_item_resource_id <> ''
    """
    return _materialize(con, sql, account)


def _ingest_csv(con: duckdb.DuckDBPyConnection, account: dict,
                window_start: datetime, window_end: datetime) -> list[dict]:
    """CUR 1.0 fallback. Legacy CUR uses slash-path column names ("lineItem/UsageStartDate")
    and lacks per-row resource_id for many services. We synthesize a service-level
    rollup key so totals still render, but those rows don't feed attribution."""
    glob = _csv_glob(account)
    cols = _describe_columns(con, glob, reader="read_csv_auto")
    if not cols:
        return []

    # CUR 1.0 columns are quoted because they contain "/"
    types_in = ",".join(f"'{t}'" for t in USAGE_LINE_ITEM_TYPES)
    sql = f"""
    SELECT
      CAST("lineItem/UsageStartDate" AS TIMESTAMP)     AS hour,
      "lineItem/ProductCode"                            AS service_code,
      COALESCE(NULLIF("lineItem/ResourceId", ''),
               'SERVICE_ROLLUP:' || "lineItem/ProductCode" || ':' || "lineItem/UsageType")
                                                       AS resource_id,
      "lineItem/UsageType"                              AS usage_type,
      CAST("lineItem/UnblendedCost" AS DOUBLE)          AS cost_usd,
      CAST("lineItem/UsageAmount" AS DOUBLE)            AS usage_qty,
      NULL                                              AS commit_sha,
      NULL                                              AS service_tag,
      NULL                                              AS split_cost_usd,
      NULL                                              AS split_resource_id,
      COALESCE("product/region", 'global')              AS region
    FROM read_csv_auto('{glob}')
    WHERE "lineItem/UsageStartDate" >= TIMESTAMP '{_naive_iso(window_start)}'
      AND "lineItem/UsageStartDate" <  TIMESTAMP '{_naive_iso(window_end)}'
      AND "lineItem/LineItemType" IN ({types_in})
    """
    return _materialize(con, sql, account)


def _materialize(con: duckdb.DuckDBPyConnection, sql: str,
                 account: dict) -> list[dict]:
    """Run the query, aggregate to (region, resource_id, hour, usage_type),
    and convert to upsert payload rows.

    Why aggregate here: CUR can split a single (resource, hour, usage_type) into
    multiple line items (e.g., savings-plan covered + discounted) — composite
    PK collapses these on upsert, but we lose split visibility. Pre-aggregating
    in DuckDB gives us a deterministic single row per PK and avoids in-batch
    PK conflicts during upsert (Postgres rejects two rows with the same PK in
    the same INSERT).
    """
    agg_sql = f"""
    SELECT
      region,
      resource_id,
      hour,
      usage_type,
      ANY_VALUE(service_code)  AS service_code,
      SUM(cost_usd)            AS cost_usd,
      SUM(usage_qty)           AS usage_qty,
      ANY_VALUE(commit_sha)    AS commit_sha,
      ANY_VALUE(service_tag)   AS service_tag,
      SUM(split_cost_usd)      AS split_cost_usd,
      ANY_VALUE(split_resource_id) AS split_resource_id
    FROM ({sql})
    GROUP BY region, resource_id, hour, usage_type
    """
    out: list[dict] = []
    cur = con.execute(agg_sql)
    while True:
        batch = cur.fetchmany(DUCKDB_FETCH_CHUNK)
        if not batch:
            break
        for r in batch:
            (region, resource_id, hour, usage_type, service_code, cost_usd,
             usage_qty, commit_sha, service_tag, split_cost_usd,
             split_resource_id) = r
            inferred = service_tag or _infer_service_tag(resource_id, service_code)
            out.append({
                "account_id": account["aws_account_id"],
                "region": region or "global",
                "resource_id": resource_id,
                "hour": _iso(hour.replace(tzinfo=timezone.utc) if hour.tzinfo is None else hour),
                "usage_type": usage_type or "",
                "service_code": service_code,
                "cost_usd": round(float(cost_usd or 0.0), 6),
                "usage_qty": float(usage_qty) if usage_qty is not None else None,
                "commit_sha": commit_sha,
                "service_tag": inferred,
                "split_cost_usd": (
                    round(float(split_cost_usd), 6)
                    if split_cost_usd is not None else None
                ),
                "split_resource_id": split_resource_id,
            })
    return out


# ---------------------------------------------------------------------------
# Rollup to cost_records
# ---------------------------------------------------------------------------

_INFERENCE_PATTERNS: list[tuple[str, str]] = [
    # Acme-demo Lambda function names → service tag
    (r"ProductsFn", "product-catalog"),
    (r"OrdersFn", "order-service"),
    (r"InventoryFn", "inventory-service"),
    (r"DbInitFn", "database-shared"),
    (r"AWS679f53fac002430cb0da5b7982bd2287", "cdk-internal"),
    # S3 buckets named after acme services
    (r"acmestore-imagesbucket", "product-catalog"),
    # ECS resources
    (r"HealthCheck", "health-check"),
    (r"CatalogWorker", "catalog-worker"),
    (r"InventoryReconciler", "inventory-reconciler"),
    # Generic AWS / infra labels
    (r"^cdk-hnb659fds-assets-", "bootstrap"),
    (r"acme-store-cur", "cost-pipeline"),
    (r":secret:.*Db.*Secret", "database-shared"),
    (r":secret:", "secrets-shared"),
    (r":db:.*acmestore", "database-shared"),
    (r":vpc-", "network-shared"),
    (r":subnet-", "network-shared"),
    (r":sg-", "network-shared"),
    (r":natgateway/", "network-shared"),
    (r":vpc-endpoint", "network-shared"),
    (r":route-table/", "network-shared"),
    (r":api/.+:apigateway", "api-gateway-shared"),
    (r"execute-api", "api-gateway-shared"),
    (r":log-group:/aws/lambda/.*ProductsFn", "product-catalog"),
    (r":log-group:/aws/lambda/.*OrdersFn", "order-service"),
    (r":log-group:/aws/lambda/.*InventoryFn", "inventory-service"),
    (r":log-group:/aws/ecs/.*health-check", "health-check"),
    (r":log-group:/aws/ecs/.*catalog-worker", "catalog-worker"),
    (r":log-group:/aws/ecs/.*inventory-reconciler", "inventory-reconciler"),
    (r":key/", "kms-shared"),
    (r":cluster/HealthCheckCluster", "ecs-cluster-shared"),
]


def _infer_service_tag(resource_id: str | None, service_code: str | None) -> str | None:
    """Best-effort fallback: infer service_tag from resource_id naming when AWS
    didn't include one in CUR. Pattern matched in order; first hit wins."""
    if not resource_id:
        return None
    import re
    for pat, tag in _INFERENCE_PATTERNS:
        if re.search(pat, resource_id):
            return tag
    return None


def _service_id_map(db: Client, org_id: str) -> dict[str, str]:
    """Map service_tag → services.id for the given org. Tag values must match
    a services.id literally (or a future services.aws_tag column — out of scope
    for M4)."""
    res = db.table("services").select("id").eq("org_id", org_id).execute()
    return {row["id"]: row["id"] for row in (res.data or [])}


def _service_code_to_resource_type(code: str | None) -> str:
    if not code:
        return "other"
    mapping = {
        "AmazonEC2": "compute",
        "AWSLambda": "compute",
        "AmazonECS": "compute",
        "AmazonRDS": "database",
        "AmazonDynamoDB": "database",
        "AmazonS3": "storage",
        "AmazonEFS": "storage",
        "AmazonCloudFront": "cdn",
        "AmazonCloudWatch": "observability",
        "AWSDataTransfer": "network",
    }
    return mapping.get(code, code.lower())


def _rollup_cost_records(rows: list[dict], svc_ids: set[str]) -> list[dict]:
    """Aggregate (service_id, date, resource_type) for rows whose service_tag
    matches a known service in the org. Untagged rows are skipped because
    cost_records.service_id is FK NOT NULL — they're still in resource_costs
    so /spend can render them."""
    bucket: dict[tuple[str, date, str], dict[str, float]] = defaultdict(
        lambda: {"amount_usd": 0.0, "usage_qty": 0.0}
    )
    for r in rows:
        svc_tag = r.get("service_tag")
        if not svc_tag or svc_tag not in svc_ids:
            continue
        d = _parse(r["hour"]).date()
        rt = _service_code_to_resource_type(r.get("service_code"))
        key = (svc_tag, d, rt)
        bucket[key]["amount_usd"] += float(r["cost_usd"])
        if r.get("usage_qty") is not None:
            bucket[key]["usage_qty"] += float(r["usage_qty"])

    out = []
    for (svc_id, d, rt), vals in bucket.items():
        amount = round(vals["amount_usd"], 4)
        qty = round(vals["usage_qty"], 4) if vals["usage_qty"] else None
        out.append({
            "service_id": svc_id,
            "date": str(d),
            "amount_usd": amount,
            "resource_type": rt,
            "usage_qty": qty,
            "unit_cost": round(amount / qty, 6) if qty else None,
        })
    return out


# ---------------------------------------------------------------------------
# Upsert helpers
# ---------------------------------------------------------------------------

def _upsert_resource_costs(db: Client, rows: list[dict]) -> int:
    if not rows:
        return 0
    # Composite PK; supabase-py needs the conflict columns explicitly.
    on_conflict = "account_id,region,resource_id,hour,usage_type"
    written = 0
    for i in range(0, len(rows), INSERT_CHUNK):
        chunk = rows[i:i + INSERT_CHUNK]
        db.table("resource_costs").upsert(chunk, on_conflict=on_conflict).execute()
        written += len(chunk)
    return written


def _upsert_cost_records(db: Client, rows: list[dict]) -> int:
    if not rows:
        return 0
    on_conflict = "service_id,date,resource_type"
    for i in range(0, len(rows), INSERT_CHUNK):
        chunk = rows[i:i + INSERT_CHUNK]
        db.table("cost_records").upsert(chunk, on_conflict=on_conflict).execute()
    return len(rows)


def _advance_cursor(db: Client, account_id: str, cursor: datetime) -> None:
    db.table("connected_aws_accounts").update({
        "last_ingest_cursor": _iso(cursor),
        "last_ingest_at": _iso(_utcnow()),
    }).eq("id", account_id).execute()


# ---------------------------------------------------------------------------
# Public entrypoint
# ---------------------------------------------------------------------------

def ingest(account: dict, db: Client, *, now: datetime | None = None) -> dict[str, Any]:
    """Run a single ingest pass for one connected_aws_accounts row.

    Returns a summary suitable for serializing to JSON.
    """
    now = now or _utcnow()
    window_start, window_end = _compute_window(account, now)

    con = _connect_duckdb()
    try:
        rows = _ingest_parquet(con, account, window_start, window_end)
        source = "parquet"
        if not rows:
            log.info(
                "No CUR 2.0 Parquet rows for account=%s window=%s..%s — trying CUR 1.0 CSV",
                account["aws_account_id"], _iso(window_start), _iso(window_end),
            )
            rows = _ingest_csv(con, account, window_start, window_end)
            source = "csv" if rows else "none"
    finally:
        con.close()

    written = _upsert_resource_costs(db, rows)

    svc_ids = set(_service_id_map(db, account["org_id"]).keys())
    cr_rows = _rollup_cost_records(rows, svc_ids)
    cr_written = _upsert_cost_records(db, cr_rows)

    _advance_cursor(db, account["id"], window_end)

    return {
        "account_id": account["aws_account_id"],
        "source": source,
        "window_start": _iso(window_start),
        "window_end": _iso(window_end),
        "resource_cost_rows": written,
        "cost_record_rows": cr_written,
    }
