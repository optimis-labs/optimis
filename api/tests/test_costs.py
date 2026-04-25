"""Tests for GET /v1/costs — real resource_costs grouping (W3)."""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.auth import get_current_org
from app.database import get_db
from app.main import app


class _Q:
    def __init__(self, db: "StubDb", table: str):
        self.db = db
        self.table_name = table
        self._filters: list[tuple[str, Any, Any]] = []

    def select(self, *_a, **_kw):
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col, vals):
        self._filters.append(("in", col, vals))
        return self

    def gte(self, col, val):
        self._filters.append(("gte", col, val))
        return self

    def lt(self, col, val):
        self._filters.append(("lt", col, val))
        return self

    def execute(self):
        rows = list(self.db.reads.get(self.table_name, []))
        for op, col, val in self._filters:
            if op == "eq":
                rows = [r for r in rows if r.get(col) == val]
            elif op == "in":
                rows = [r for r in rows if r.get(col) in val]
        return SimpleNamespace(data=rows, count=len(rows))


class StubDb:
    def __init__(self, reads: dict[str, list[dict]]):
        self.reads = reads

    def table(self, name: str) -> _Q:
        return _Q(self, name)


@pytest.fixture
def client_no_aws():
    db = StubDb(reads={"connected_aws_accounts": []})
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_org] = lambda: "org-test"
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def client_with_data():
    db = StubDb(reads={
        "connected_aws_accounts": [
            {"aws_account_id": "123456", "org_id": "org-test", "status": "active"},
        ],
        "resource_costs": [
            {"account_id": "123456", "service_tag": "AmazonS3", "service_code": "AmazonS3",
             "cost_usd": 1.50, "hour": "2026-04-20T10:00:00Z"},
            {"account_id": "123456", "service_tag": "AmazonS3", "service_code": "AmazonS3",
             "cost_usd": 0.50, "hour": "2026-04-21T10:00:00Z"},
            {"account_id": "123456", "service_tag": None, "service_code": "AWSLambda",
             "cost_usd": 2.00, "hour": "2026-04-22T10:00:00Z"},
        ],
    })
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_org] = lambda: "org-test"
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_costs_returns_empty_when_no_aws_account(client_no_aws: TestClient):
    res = client_no_aws.get("/v1/costs", headers={"Authorization": "Bearer token"})
    assert res.status_code == 200
    assert res.json() == []


def test_costs_groups_by_service_tag(client_with_data: TestClient):
    res = client_with_data.get("/v1/costs?range=30d", headers={"Authorization": "Bearer token"})
    assert res.status_code == 200
    body = res.json()
    ids = {s["service_id"] for s in body}
    assert "AmazonS3" in ids
    assert "AWSLambda" in ids


def test_costs_service_tag_wins_over_service_code(client_with_data: TestClient):
    res = client_with_data.get("/v1/costs?range=30d", headers={"Authorization": "Bearer token"})
    body = res.json()
    s3 = next((s for s in body if s["service_id"] == "AmazonS3"), None)
    assert s3 is not None
    assert s3["total_usd"] == pytest.approx(2.0, abs=0.01)


def test_costs_sorted_by_total_desc(client_with_data: TestClient):
    res = client_with_data.get("/v1/costs?range=30d", headers={"Authorization": "Bearer token"})
    body = res.json()
    totals = [s["total_usd"] for s in body]
    assert totals == sorted(totals, reverse=True)


def test_costs_repo_param_is_ignored(client_with_data: TestClient):
    res_with = client_with_data.get("/v1/costs?repo=example/repo&range=30d", headers={"Authorization": "Bearer token"})
    res_without = client_with_data.get("/v1/costs?range=30d", headers={"Authorization": "Bearer token"})
    assert res_with.status_code == 200
    assert res_without.status_code == 200
    assert len(res_with.json()) == len(res_without.json())
