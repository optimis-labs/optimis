"""Tests for the M4 CUR ingester (app/services/cur_ingest.py).

We write a tiny Parquet file to disk with the CUR 2.0 column names the
ingester expects, then point _parquet_glob at it. DuckDB happily reads local
parquet without httpfs, so we don't need any AWS credentials in CI.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import duckdb
import pytest

from app.services import cur_ingest


# ---------------------------------------------------------------------------
# Stub Supabase
# ---------------------------------------------------------------------------

class _Q:
    def __init__(self, db: "StubDb", table: str):
        self.db = db
        self.table = table
        self._filters: list[tuple[str, str, Any]] = []

    def select(self, *_a, **_kw): return self
    def eq(self, c, v): self._filters.append(("eq", c, v)); return self

    def upsert(self, rows, on_conflict=None):
        rows = rows if isinstance(rows, list) else [rows]
        self.db.writes.append((self.table, "upsert", on_conflict, rows))
        # Apply to fake store keyed by composite PK
        store = self.db.store.setdefault(self.table, {})
        for r in rows:
            if self.table == "resource_costs":
                pk = (r["account_id"], r["region"], r["resource_id"], r["hour"], r["usage_type"])
            elif self.table == "cost_records":
                pk = (r["service_id"], r["date"], r["resource_type"])
            else:
                pk = id(r)
            store[pk] = r
        return self

    def update(self, values):
        self.db.writes.append((self.table, "update", None, [values]))
        return self

    def execute(self):
        if self.table in self.db.store:
            return SimpleNamespace(data=list(self.db.store[self.table].values()))
        return SimpleNamespace(data=list(self.db.reads.get(self.table, [])))


class StubDb:
    def __init__(self, reads: dict[str, list[dict]] | None = None):
        self.writes: list[tuple[str, str, str | None, list[dict]]] = []
        self.reads = reads or {}
        self.store: dict[str, dict] = {}

    def table(self, name: str) -> _Q:
        return _Q(self, name)


# ---------------------------------------------------------------------------
# Parquet fixture
# ---------------------------------------------------------------------------

@pytest.fixture
def parquet_fixture(tmp_path: Path) -> Path:
    """Write a CUR 2.0-shaped Parquet file with:
    - 2 usage rows on the same (resource, hour, usage_type) → tests aggregation
    - 1 row with optimis tag → exercises tag pass-through
    - 1 split-cost row
    - 1 row that should be filtered out (Tax line item)
    """
    out = tmp_path / "fixture.parquet"
    con = duckdb.connect(":memory:")
    # Build rows with a real MAP(VARCHAR, VARCHAR) for resource_tags so the
    # parquet schema matches CUR 2.0 exports.
    empty = "MAP{}::MAP(VARCHAR, VARCHAR)"
    bad_tag = "MAP{'user_optimis_commit_sha':'sha-bad','user_optimis_service':'acme-images'}::MAP(VARCHAR, VARCHAR)"
    orders_tag = "MAP{'user_optimis_commit_sha':'sha-orders','user_optimis_service':'acme-orders'}::MAP(VARCHAR, VARCHAR)"
    con.execute(f"""
        CREATE TABLE cur AS
        SELECT
            CAST(col0 AS TIMESTAMP)        AS line_item_usage_start_date,
            CAST(col1 AS VARCHAR)          AS line_item_product_code,
            CAST(col2 AS VARCHAR)          AS line_item_resource_id,
            CAST(col3 AS VARCHAR)          AS line_item_usage_type,
            CAST(col4 AS VARCHAR)          AS line_item_line_item_type,
            CAST(col5 AS DOUBLE)           AS line_item_unblended_cost,
            CAST(col6 AS DOUBLE)           AS line_item_usage_amount,
            col7                           AS resource_tags,
            CAST(col8 AS DOUBLE)           AS split_line_item_split_cost,
            CAST(col9 AS VARCHAR)          AS split_line_item_parent_resource_id,
            CAST(col10 AS VARCHAR)         AS product_region_code
        FROM (VALUES
          (TIMESTAMP '2026-04-20 10:00:00', 'AWSLambda',
           'arn:aws:lambda:us-east-1:1:function:storefront', 'Lambda-GB-Second',
           'Usage', 1.50, 100.0, {empty}, NULL, NULL, 'us-east-1'),
          (TIMESTAMP '2026-04-20 10:00:00', 'AWSLambda',
           'arn:aws:lambda:us-east-1:1:function:storefront', 'Lambda-GB-Second',
           'SavingsPlanCoveredUsage', 0.50, 30.0, {empty}, NULL, NULL, 'us-east-1'),
          (TIMESTAMP '2026-04-20 11:00:00', 'AmazonS3',
           'arn:aws:s3:::acme-images', 'TimedStorage-ByteHrs',
           'Usage', 4.20, 1024.0, {bad_tag}, NULL, NULL, 'us-east-1'),
          (TIMESTAMP '2026-04-20 12:00:00', 'AmazonECS',
           'arn:aws:ecs:us-east-1:1:task/orders', 'CPU-Reserved',
           'Usage', 2.00, 60.0, {orders_tag}, 1.80,
           'arn:aws:ecs:us-east-1:1:task/orders', 'us-east-1'),
          (TIMESTAMP '2026-04-20 13:00:00', 'AmazonEC2',
           'arn:aws:ec2:us-east-1:1:instance/i-1', 'BoxUsage:t3.medium',
           'Tax', 0.10, 0.0, {empty}, NULL, NULL, 'us-east-1'),
          (TIMESTAMP '2026-04-20 14:00:00', 'AmazonS3',
           NULL, 'TimedStorage-ByteHrs',
           'Usage', 5.00, 100.0, {empty}, NULL, NULL, 'us-east-1')
        )
    """)
    con.execute(f"COPY cur TO '{out}' (FORMAT PARQUET)")
    con.close()
    return out


@pytest.fixture
def patched(monkeypatch, parquet_fixture: Path):
    """Point the ingester at the local fixture and skip the S3-secret setup."""
    monkeypatch.setattr(
        cur_ingest,
        "_parquet_glob",
        lambda account: str(parquet_fixture),
    )
    monkeypatch.setattr(
        cur_ingest,
        "_csv_glob",
        lambda account: str(parquet_fixture.parent / "no-such-csv.csv.gz"),
    )

    def _local_con():
        return duckdb.connect(":memory:")

    monkeypatch.setattr(cur_ingest, "_connect_duckdb", _local_con)


# ---------------------------------------------------------------------------
# Account fixture
# ---------------------------------------------------------------------------

ACCOUNT = {
    "id": "aws-acme-prod",
    "org_id": "org_acme_demo",
    "aws_account_id": "160631388992",
    "cur_bucket": "acme-store-cur",
    "cur_prefix": "cur2/acme-cur-v2/data/",
    "regions": ["us-east-1"],
    "last_ingest_cursor": None,
}

NOW = datetime(2026, 4, 21, 0, 0, tzinfo=timezone.utc)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def test_ingest_writes_aggregated_resource_costs(patched, monkeypatch):
    db = StubDb(reads={"services": [{"id": "acme-images"}, {"id": "acme-orders"}]})
    summary = cur_ingest.ingest(ACCOUNT, db, now=NOW)

    assert summary["source"] == "parquet"
    # 6 fixture rows → after Tax filter (-1) and NULL resource_id filter (-1)
    # → 4 base rows; the two (lambda, hour=10, usage_type) rows aggregate → 3 PKs.
    assert summary["resource_cost_rows"] == 3

    rc_rows = list(db.store["resource_costs"].values())
    by_resource = {r["resource_id"]: r for r in rc_rows}

    # Aggregation: $1.50 + $0.50 = $2.00 on the lambda
    lambda_row = by_resource["arn:aws:lambda:us-east-1:1:function:storefront"]
    assert lambda_row["cost_usd"] == 2.0
    assert lambda_row["usage_qty"] == 130.0
    assert lambda_row["usage_type"] == "Lambda-GB-Second"
    assert lambda_row["account_id"] == "160631388992"
    assert lambda_row["region"] == "us-east-1"

    # Tag passthrough
    s3_row = by_resource["arn:aws:s3:::acme-images"]
    assert s3_row["commit_sha"] == "sha-bad"
    assert s3_row["service_tag"] == "acme-images"

    # Split-cost row
    ecs_row = by_resource["arn:aws:ecs:us-east-1:1:task/orders"]
    assert ecs_row["split_cost_usd"] == 1.80
    assert ecs_row["commit_sha"] == "sha-orders"


def test_ingest_rolls_up_cost_records_only_for_known_services(patched):
    db = StubDb(reads={"services": [{"id": "acme-images"}]})  # acme-orders NOT in services
    cur_ingest.ingest(ACCOUNT, db, now=NOW)

    cr_rows = list(db.store.get("cost_records", {}).values())
    # Only acme-images (S3 row) should roll up; acme-orders tag exists in CUR
    # but not in services table → skipped to avoid FK violation.
    assert [r["service_id"] for r in cr_rows] == ["acme-images"]
    assert cr_rows[0]["resource_type"] == "storage"
    assert cr_rows[0]["amount_usd"] == 4.2


def test_ingest_advances_cursor(patched):
    db = StubDb(reads={"services": []})
    cur_ingest.ingest(ACCOUNT, db, now=NOW)
    cursor_writes = [w for w in db.writes
                     if w[0] == "connected_aws_accounts" and w[1] == "update"]
    assert len(cursor_writes) == 1
    payload = cursor_writes[0][3][0]
    assert payload["last_ingest_cursor"].startswith("2026-04-21T00:00:00")
    assert "last_ingest_at" in payload


def test_ingest_is_idempotent(patched):
    """Re-running over the same window must not duplicate resource_costs."""
    db = StubDb(reads={"services": []})
    cur_ingest.ingest(ACCOUNT, db, now=NOW)
    first = dict(db.store["resource_costs"])
    cur_ingest.ingest(ACCOUNT, db, now=NOW)
    second = dict(db.store["resource_costs"])
    assert first.keys() == second.keys()
    # Same PKs, same total cost (composite-PK upsert collapses duplicates)
    assert sum(r["cost_usd"] for r in first.values()) == \
           sum(r["cost_usd"] for r in second.values())


def test_compute_window_uses_start_of_month_when_no_cursor():
    start, end = cur_ingest._compute_window(
        {"last_ingest_cursor": None},
        datetime(2026, 4, 25, 14, 0, tzinfo=timezone.utc),
    )
    assert start == datetime(2026, 4, 1, 0, 0, tzinfo=timezone.utc)
    assert end == datetime(2026, 4, 25, 14, 0, tzinfo=timezone.utc)


def test_compute_window_applies_72h_restatement_lookback():
    cursor = datetime(2026, 4, 25, 12, 0, tzinfo=timezone.utc)
    now = datetime(2026, 4, 26, 8, 0, tzinfo=timezone.utc)
    start, end = cur_ingest._compute_window({"last_ingest_cursor": cursor}, now)
    # cursor - 72h, but not before start of month
    assert start == datetime(2026, 4, 22, 12, 0, tzinfo=timezone.utc)
    assert end == now


def test_compute_window_clamps_to_start_of_month():
    cursor = datetime(2026, 4, 1, 12, 0, tzinfo=timezone.utc)
    now = datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc)
    start, end = cur_ingest._compute_window({"last_ingest_cursor": cursor}, now)
    # cursor - 72h would be in March; clamp to April 1.
    assert start == datetime(2026, 4, 1, 0, 0, tzinfo=timezone.utc)


def test_csv_fallback_when_parquet_returns_zero_rows(monkeypatch, tmp_path):
    """If the Parquet glob matches no files, fall back to CUR 1.0 CSV."""
    # Build a tiny CUR 1.0 CSV
    csv_path = tmp_path / "cur1.csv"
    csv_path.write_text(
        '"lineItem/UsageStartDate","lineItem/ProductCode","lineItem/ResourceId",'
        '"lineItem/UsageType","lineItem/LineItemType","lineItem/UnblendedCost",'
        '"lineItem/UsageAmount","product/region"\n'
        '"2026-04-20T09:00:00Z","AmazonEC2","i-1","BoxUsage:t3.medium","Usage","1.5","1","us-east-1"\n'
    )

    monkeypatch.setattr(cur_ingest, "_parquet_glob",
                        lambda account: str(tmp_path / "nonexistent" / "*.parquet"))
    monkeypatch.setattr(cur_ingest, "_csv_glob", lambda account: str(csv_path))
    monkeypatch.setattr(cur_ingest, "_connect_duckdb",
                        lambda: duckdb.connect(":memory:"))

    db = StubDb(reads={"services": []})
    summary = cur_ingest.ingest(ACCOUNT, db, now=NOW)
    assert summary["source"] == "csv"
    assert summary["resource_cost_rows"] == 1
    rc = list(db.store["resource_costs"].values())[0]
    assert rc["resource_id"] == "i-1"
    assert rc["cost_usd"] == 1.5


def test_no_data_returns_clean_summary(monkeypatch, tmp_path):
    """Parquet absent + CSV absent → empty result, no crash, cursor still advances."""
    monkeypatch.setattr(cur_ingest, "_parquet_glob",
                        lambda account: str(tmp_path / "nope" / "*.parquet"))
    monkeypatch.setattr(cur_ingest, "_csv_glob",
                        lambda account: str(tmp_path / "nope" / "*.csv.gz"))
    monkeypatch.setattr(cur_ingest, "_connect_duckdb",
                        lambda: duckdb.connect(":memory:"))

    db = StubDb(reads={"services": []})
    summary = cur_ingest.ingest(ACCOUNT, db, now=NOW)
    assert summary["resource_cost_rows"] == 0
    assert summary["source"] == "none"
    # Cursor still advances even when the window had no data — next ingest
    # picks up from here without re-scanning empty months.
    assert any(w[0] == "connected_aws_accounts" and w[1] == "update"
               for w in db.writes)
