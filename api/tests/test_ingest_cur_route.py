"""Tests for POST /v1/ingest/cur/run — the M4 cron entrypoint.

Stubs the ingest service and the attribution engine to assert orchestration:
auth, account iteration, attribution dispatch, account_id query filtering.
"""
from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app
from app.routes import ingest as ingest_route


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

    def execute(self):
        rows = list(self.db.reads.get(self.table, []))
        for op, col, val in self._filters:
            if op == "eq":
                rows = [r for r in rows if r.get(col) == val]
        return SimpleNamespace(data=rows)


class StubDb:
    def __init__(self, accounts: list[dict]):
        self.reads = {"connected_aws_accounts": accounts}

    def table(self, name: str) -> _Q:
        return _Q(self, name)


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

ACME = {
    "id": "aws-acme-prod",
    "org_id": "org_acme_demo",
    "aws_account_id": "160631388992",
    "cur_bucket": "acme-store-cur",
    "cur_prefix": "cur2/acme-cur-v2/data/",
    "regions": ["us-east-1"],
    "status": "active",
    "last_ingest_cursor": None,
}
INACTIVE = {**ACME, "id": "aws-other", "aws_account_id": "999",
            "status": "connecting"}


@pytest.fixture
def db() -> StubDb:
    return StubDb([ACME, INACTIVE])


@pytest.fixture
def client(db: StubDb, monkeypatch):
    calls = {"ingest": [], "attribute": []}

    def fake_ingest(account, db, *, now=None):
        calls["ingest"].append(account["id"])
        return {
            "account_id": account["aws_account_id"],
            "source": "parquet",
            "window_start": "2026-04-20T00:00:00Z",
            "window_end": "2026-04-21T00:00:00Z",
            "resource_cost_rows": 42,
            "cost_record_rows": 7,
        }

    def fake_attribute(account_id, window_start, window_end, db=None, org_id=None):
        calls["attribute"].append({
            "account_id": account_id,
            "org_id": org_id,
            "window_start": window_start,
            "window_end": window_end,
        })
        return 13

    monkeypatch.setattr(ingest_route.cur_ingest, "ingest", fake_ingest)
    monkeypatch.setattr(ingest_route.attribution_svc, "attribute_window", fake_attribute)

    app.dependency_overrides[get_db] = lambda: db
    try:
        c = TestClient(app)
        c._calls = calls  # type: ignore[attr-defined]
        yield c
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def test_requires_api_key(client: TestClient):
    res = client.post("/v1/ingest/cur/run")
    assert res.status_code == 401


def test_rejects_wrong_api_key(client: TestClient):
    res = client.post(
        "/v1/ingest/cur/run",
        headers={"Authorization": "Bearer nope"},
    )
    assert res.status_code == 401


def test_iterates_only_active_accounts(client: TestClient):
    res = client.post(
        "/v1/ingest/cur/run",
        headers={"Authorization": "Bearer dev-secret-key"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["accounts_processed"] == 1
    assert client._calls["ingest"] == ["aws-acme-prod"]
    assert len(client._calls["attribute"]) == 1
    attr = client._calls["attribute"][0]
    assert attr["account_id"] == "160631388992"
    assert attr["org_id"] == "org_acme_demo"
    assert attr["window_start"] == datetime(2026, 4, 20, 0, 0, tzinfo=timezone.utc)
    assert attr["window_end"] == datetime(2026, 4, 21, 0, 0, tzinfo=timezone.utc)


def test_account_id_query_filters_to_one(client: TestClient):
    res = client.post(
        "/v1/ingest/cur/run?account_id=aws-acme-prod",
        headers={"Authorization": "Bearer dev-secret-key"},
    )
    assert res.status_code == 200
    assert res.json()["accounts_processed"] == 1
    assert client._calls["ingest"] == ["aws-acme-prod"]


def test_account_id_query_with_no_match_processes_zero(client: TestClient):
    res = client.post(
        "/v1/ingest/cur/run?account_id=nonexistent",
        headers={"Authorization": "Bearer dev-secret-key"},
    )
    assert res.status_code == 200
    assert res.json()["accounts_processed"] == 0
    assert client._calls["ingest"] == []
    assert client._calls["attribute"] == []


def test_skips_attribution_when_no_rows_ingested(client: TestClient, monkeypatch):
    """If the ingester returns 0 rows, don't pay the attribution cost."""
    def empty_ingest(account, db, *, now=None):
        return {
            "account_id": account["aws_account_id"],
            "source": "none",
            "window_start": "2026-04-20T00:00:00Z",
            "window_end": "2026-04-21T00:00:00Z",
            "resource_cost_rows": 0,
            "cost_record_rows": 0,
        }
    monkeypatch.setattr(ingest_route.cur_ingest, "ingest", empty_ingest)

    res = client.post(
        "/v1/ingest/cur/run",
        headers={"Authorization": "Bearer dev-secret-key"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["results"][0]["attribution_rows"] == 0
    assert client._calls["attribute"] == []
