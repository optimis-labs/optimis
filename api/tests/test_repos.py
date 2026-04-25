"""Tests for repo endpoints added/changed by the honest-product refactor."""
from __future__ import annotations

import subprocess
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.auth import get_current_org, get_github_token
from app.database import get_db
from app.main import app
from app.routes import repos as repos_module
from app.services import github_sync


# ---------------------------------------------------------------------------
# Stubs
# ---------------------------------------------------------------------------

class _Q:
    def __init__(self, db: "StubDb", table: str):
        self.db = db
        self.table_name = table
        self._filters: list[tuple[str, Any, Any]] = []
        self._deleted = False

    def select(self, *_a, **_kw):
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def maybe_single(self):
        return self

    def single(self):
        return self

    def insert(self, row):
        self.db.inserts.append((self.table_name, row))
        fake_id = 99
        self.db.reads.setdefault(self.table_name, [])
        row_with_id = {**row, "id": fake_id, "connected_at": "2026-04-25T00:00:00Z"}
        self.db.reads[self.table_name].append(row_with_id)
        return _ResultQ([row_with_id])

    def delete(self):
        return _DeleteQ(self.db, self.table_name, self._filters)

    def execute(self):
        rows = list(self.db.reads.get(self.table_name, []))
        for op, col, val in self._filters:
            if op == "eq":
                rows = [r for r in rows if r.get(col) == val]
        return SimpleNamespace(data=rows)


class _ResultQ:
    def __init__(self, data):
        self._data = data

    def execute(self):
        return SimpleNamespace(data=self._data)


class _DeleteQ:
    def __init__(self, db: "StubDb", table: str, filters):
        self.db = db
        self.table_name = table
        self._filters = filters

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def execute(self):
        rows = list(self.db.reads.get(self.table_name, []))
        for op, col, val in self._filters:
            if op == "eq":
                rows = [r for r in rows if r.get(col) != val]
        self.db.deletes.append((self.table_name, self._filters))
        self.db.reads[self.table_name] = rows
        return SimpleNamespace(data=[])


class StubDb:
    def __init__(self, reads: dict | None = None):
        self.reads: dict[str, list] = reads or {}
        self.inserts: list = []
        self.deletes: list = []

    def table(self, name: str) -> _Q:
        return _Q(self, name)


# ---------------------------------------------------------------------------
# GET /v1/repos/available
# ---------------------------------------------------------------------------

def _make_gh_repo(full_name: str, private: bool = False) -> dict:
    owner, name = full_name.split("/")
    return {
        "full_name": full_name,
        "default_branch": "main",
        "private": private,
        "description": f"description of {name}",
        "owner": {"login": owner, "avatar_url": "https://example.com/avatar.png"},
        "stargazers_count": 0,
        "updated_at": "2026-04-25T00:00:00Z",
    }


@pytest.fixture
def available_client(monkeypatch):
    db = StubDb(reads={
        "connected_repos": [
            {"github_full_name": "owner/already-connected", "org_id": "org-test"},
        ]
    })
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_org] = lambda: "org-test"
    app.dependency_overrides[get_github_token] = lambda: "test-token"

    monkeypatch.setattr(
        repos_module,
        "_github_get",
        lambda path, params=None, token=None, **_kw: [
            _make_gh_repo("owner/repo-one"),
            _make_gh_repo("owner/already-connected"),
            _make_gh_repo("owner/repo-two", private=True),
        ] if params and params.get("page", 1) == 1 else [],
    )

    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_available_repos_excludes_already_connected(available_client: TestClient):
    res = available_client.get("/v1/repos/available")
    assert res.status_code == 200
    full_names = [r["full_name"] for r in res.json()]
    assert "owner/already-connected" not in full_names
    assert "owner/repo-one" in full_names
    assert "owner/repo-two" in full_names


def test_available_repos_returns_401_without_token():
    app.dependency_overrides[get_current_org] = lambda: "org-test"
    app.dependency_overrides[get_db] = lambda: StubDb()
    app.dependency_overrides[get_github_token] = lambda: None
    try:
        client = TestClient(app)
        res = client.get("/v1/repos/available")
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# W6 — Zombie row rollback
# ---------------------------------------------------------------------------

@pytest.fixture
def connect_client(monkeypatch):
    db = StubDb(reads={"connected_repos": []})
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_org] = lambda: "org-test"
    app.dependency_overrides[get_github_token] = lambda: "test-token"
    try:
        yield TestClient(app), db
    finally:
        app.dependency_overrides.clear()


def test_connect_repo_rolls_back_on_sync_failure(connect_client, monkeypatch):
    client, db = connect_client

    def fail_sync(*_args, **_kwargs):
        raise httpx.HTTPError("connection refused")

    monkeypatch.setattr(github_sync, "fetch_repo_commits", fail_sync)

    res = client.post(
        "/v1/repos",
        json={"github_full_name": "owner/new-repo", "default_branch": "main"},
    )
    assert res.status_code == 502

    remaining = db.reads.get("connected_repos", [])
    assert all(r["github_full_name"] != "owner/new-repo" for r in remaining)
