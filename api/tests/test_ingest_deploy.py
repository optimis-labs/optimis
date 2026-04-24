"""Tests for POST /v1/ingest/deploy — the deploy manifest endpoint (M2).

Uses a stub Supabase client that records every table operation, so we can
assert the exact writes performed without hitting a real DB.
"""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app


class _FluentQuery:
    def __init__(self, db: "StubDb", table: str):
        self.db = db
        self.table_name = table
        self._filters: list[tuple[str, Any, Any]] = []

    # read path
    def select(self, *_a: Any, **_kw: Any) -> "_FluentQuery":
        self._action = "select"
        return self

    def eq(self, col: str, val: Any) -> "_FluentQuery":
        self._filters.append(("eq", col, val))
        return self

    def limit(self, _n: int) -> "_FluentQuery":
        return self

    # write path
    def upsert(self, rows: Any, on_conflict: str | None = None) -> "_FluentQuery":
        rows_list = rows if isinstance(rows, list) else [rows]
        self.db.writes.append((self.table_name, "upsert", on_conflict, rows_list))
        self._rows = rows_list
        return self

    def insert(self, rows: Any) -> "_FluentQuery":
        rows_list = rows if isinstance(rows, list) else [rows]
        self.db.writes.append((self.table_name, "insert", None, rows_list))
        self._rows = rows_list
        return self

    def update(self, values: dict) -> "_FluentQuery":
        self.db.writes.append((self.table_name, "update", None, [values]))
        return self

    def execute(self) -> SimpleNamespace:
        data = self.db.read_responses.get(self.table_name, [])
        return SimpleNamespace(data=list(data))


class StubDb:
    def __init__(self, read_responses: dict[str, list[dict]] | None = None):
        self.writes: list[tuple[str, str, str | None, list[dict]]] = []
        self.read_responses = read_responses or {}

    def table(self, name: str) -> _FluentQuery:
        return _FluentQuery(self, name)


@pytest.fixture
def db() -> StubDb:
    return StubDb(
        read_responses={
            # no matching connected_repo → org_id lookup returns None
            "connected_repos": [],
            # no existing commit yet
            "commits": [],
        }
    )


@pytest.fixture
def client(db: StubDb) -> TestClient:
    app.dependency_overrides[get_db] = lambda: db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def _payload() -> dict[str, Any]:
    return {
        "commit_sha": "deadbeef1234",
        "repo": "acme/store",
        "branch": "main",
        "pr_number": 847,
        "deployed_at": "2026-04-20T14:32:00Z",
        "author": "alice",
        "author_email": "alice@acme.io",
        "message": "feat: batch processor",
        "services_touched": ["api-service", "worker"],
        "iac_changes": [
            {
                "action": "create",
                "resource_type": "aws_rds_instance",
                "name": "api-db-replica",
                "estimated_monthly_usd": 340.00,
            },
            {
                "action": "modify",
                "resource_type": "aws_ecs_service",
                "name": "api-prod",
                "attribute": "desired_count",
                "from": 2,
                "to": 4,
                "estimated_monthly_usd": 180.00,
            },
        ],
        "deployed_resources": [
            {"type": "rds_instance", "id": "api-db-replica", "region": "us-east-1", "account": "160631388992"},
        ],
        "tags_applied": True,
    }


# --- auth --------------------------------------------------------------------

def test_deploy_requires_api_key(client: TestClient) -> None:
    res = client.post("/v1/ingest/deploy", json=_payload())
    assert res.status_code == 401


def test_deploy_rejects_wrong_api_key(client: TestClient) -> None:
    res = client.post(
        "/v1/ingest/deploy",
        headers={"Authorization": "Bearer nope"},
        json=_payload(),
    )
    assert res.status_code == 401


# --- happy path --------------------------------------------------------------

def test_deploy_happy_path(client: TestClient, db: StubDb) -> None:
    res = client.post(
        "/v1/ingest/deploy",
        headers={"Authorization": "Bearer dev-secret-key"},
        json=_payload(),
    )
    assert res.status_code == 200, res.text
    body = res.json()

    assert body["bucket_a_estimate_usd"] == 520.00
    assert body["tags_applied"] is True
    assert len(body["deploy_id"]) > 10  # uuid-ish

    tables_written = [w[0] for w in db.writes]
    assert "commits" in tables_written
    assert "deploys" in tables_written
    assert "service_changes" in tables_written

    # commit upsert uses sha as conflict key
    commit_writes = [w for w in db.writes if w[0] == "commits" and w[1] == "upsert"]
    assert len(commit_writes) == 1
    assert commit_writes[0][2] == "sha"
    assert commit_writes[0][3][0]["sha"] == "deadbeef1234"
    assert commit_writes[0][3][0]["author_email"] == "alice@acme.io"

    # deploys: single insert, fresh row
    deploy_writes = [w for w in db.writes if w[0] == "deploys"]
    assert len(deploy_writes) == 1
    assert deploy_writes[0][1] == "insert"
    drow = deploy_writes[0][3][0]
    assert drow["commit_sha"] == "deadbeef1234"
    assert drow["bucket_a_estimate_usd"] == 520.00
    assert drow["tags_applied"] is True
    assert drow["services_touched"] == ["api-service", "worker"]
    assert len(drow["iac_changes"]) == 2
    assert len(drow["deployed_resources"]) == 1

    # service_changes upsert: one row per touched service
    sc_writes = [w for w in db.writes if w[0] == "service_changes"]
    assert len(sc_writes) == 1
    assert sc_writes[0][1] == "upsert"
    assert sc_writes[0][2] == "commit_sha,service_id"
    sc_rows = sc_writes[0][3]
    assert {r["service_id"] for r in sc_rows} == {"api-service", "worker"}
    # IaC present → high confidence, per-service delta split
    for r in sc_rows:
        assert r["change_type"] == "infra"
        assert r["confidence"] == "high"
        assert r["estimated_delta_usd"] == 260.00  # 520/2


def test_deploy_without_iac_is_application_change(client: TestClient, db: StubDb) -> None:
    payload = _payload()
    payload["iac_changes"] = []
    res = client.post(
        "/v1/ingest/deploy",
        headers={"Authorization": "Bearer dev-secret-key"},
        json=payload,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["bucket_a_estimate_usd"] == 0.0

    sc_rows = next(w[3] for w in db.writes if w[0] == "service_changes")
    assert all(r["change_type"] == "application" for r in sc_rows)
    assert all(r["confidence"] == "medium" for r in sc_rows)
    assert all(r["estimated_delta_usd"] is None for r in sc_rows)


def test_deploy_validates_payload_shape(client: TestClient) -> None:
    # missing required fields → 422
    res = client.post(
        "/v1/ingest/deploy",
        headers={"Authorization": "Bearer dev-secret-key"},
        json={"commit_sha": "abc"},
    )
    assert res.status_code == 422
