"""
Tests for POST /v1/estimate/preview — the IDE-facing estimation endpoint.

Unlike /v1/estimate, this endpoint must:
  - not require pr_number
  - not write to pr_estimates
  - reuse estimate_services() unchanged
  - still enforce the API key
"""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app


class _FluentQuery:
    """
    Minimal stand-in for the supabase-py query builder. It records filter calls
    for debuggability and returns a SimpleNamespace with .data from .execute().
    """

    def __init__(self, data: list[dict[str, Any]]) -> None:
        self._data = data

    def select(self, *_: str, **__: Any) -> "_FluentQuery":
        return self

    def eq(self, *_: Any, **__: Any) -> "_FluentQuery":
        return self

    def gte(self, *_: Any, **__: Any) -> "_FluentQuery":
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=self._data)


class StubDb:
    """
    Records every .table() call. Returns canned data for services and
    cost_records; asserts we never touch pr_estimates by tracking calls.
    """

    def __init__(self, services: list[dict[str, Any]], cost_records: list[dict[str, Any]]) -> None:
        self._services = services
        self._cost_records = cost_records
        self.table_calls: list[str] = []

    def table(self, name: str) -> _FluentQuery:
        self.table_calls.append(name)
        if name == "services":
            return _FluentQuery(self._services)
        if name == "cost_records":
            return _FluentQuery(self._cost_records)
        # Any other table — including pr_estimates — returns empty and is
        # caught by assertions downstream.
        return _FluentQuery([])


@pytest.fixture
def seeded_db() -> StubDb:
    services = [
        {
            "id": "auth-service",
            "name": "Auth Service",
            "team": "Identity",
            "repo_paths": ["lambdas/auth/"],
            "aws_tags": [{"service": "auth"}],
            "cost_baseline": 2000.0,
            "org_id": "org_demo",
        },
        {
            "id": "billing-service",
            "name": "Billing Service",
            "team": "Payments",
            "repo_paths": ["services/billing/"],
            "aws_tags": [],
            "cost_baseline": 500.0,
            "org_id": "org_demo",
        },
    ]
    # 30 days × $66.67/day ≈ $2000 baseline for auth-service
    cost_records = [{"amount_usd": 66.67} for _ in range(30)]
    return StubDb(services, cost_records)


@pytest.fixture
def client(seeded_db: StubDb) -> TestClient:
    app.dependency_overrides[get_db] = lambda: seeded_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def _payload() -> dict[str, Any]:
    return {
        "repo": "example/test-repo",
        "changed_files": [
            {"path": "lambdas/auth/handler.py", "change_type": "application"}
        ],
        "threshold_pct": 10.0,
    }


def test_preview_requires_api_key(client: TestClient) -> None:
    res = client.post("/v1/estimate/preview", json=_payload())
    assert res.status_code == 401


def test_preview_rejects_wrong_api_key(client: TestClient) -> None:
    res = client.post(
        "/v1/estimate/preview",
        headers={"Authorization": "Bearer not-the-key"},
        json=_payload(),
    )
    assert res.status_code == 401


def test_preview_returns_service_delta(client: TestClient, seeded_db: StubDb) -> None:
    res = client.post(
        "/v1/estimate/preview",
        headers={"Authorization": "Bearer dev-secret-key"},
        json=_payload(),
    )
    assert res.status_code == 200, res.text
    body = res.json()

    assert "total_delta_usd" in body
    assert "services" in body
    assert "gate_status" in body
    assert "estimated_at" in body
    # IDE endpoint does NOT echo repo/pr_number.
    assert "repo" not in body
    assert "pr_number" not in body

    # Application change @ 5% of ~$2000 baseline ≈ $100.
    assert len(body["services"]) == 1
    svc = body["services"][0]
    assert svc["service_id"] == "auth-service"
    assert svc["delta_usd"] == pytest.approx(100.05, abs=0.1)
    assert svc["confidence"] == "high"
    assert "baseline_pct" in svc["method"]
    assert body["total_delta_usd"] == pytest.approx(svc["delta_usd"], abs=0.01)


def test_preview_does_not_write_to_pr_estimates(
    client: TestClient, seeded_db: StubDb
) -> None:
    res = client.post(
        "/v1/estimate/preview",
        headers={"Authorization": "Bearer dev-secret-key"},
        json=_payload(),
    )
    assert res.status_code == 200, res.text
    # The critical contract: the IDE path must be side-effect-free.
    assert "pr_estimates" not in seeded_db.table_calls


def test_preview_handles_no_matching_service(client: TestClient) -> None:
    res = client.post(
        "/v1/estimate/preview",
        headers={"Authorization": "Bearer dev-secret-key"},
        json={
            "repo": "example/test-repo",
            "changed_files": [{"path": "docs/README.md", "change_type": "config"}],
            "threshold_pct": 10.0,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["services"] == []
    assert body["total_delta_usd"] == 0.0
    assert body["gate_status"] == "pass"
