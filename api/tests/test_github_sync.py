import json
import subprocess

import httpx

from app.services import github_sync
from app.services.github_sync import normalize_github_sync_payload


def test_normalize_github_sync_payload_keeps_real_repo_history():
    commits = [
        {
            "sha": "abc123",
            "commit": {
                "author": {"name": "Ada", "date": "2026-04-12T12:00:00Z"},
                "message": "feat: add repo selector\n\nLonger body",
            },
            "author": {"login": "ada"},
        }
    ]
    pulls = [
        {
            "number": 17,
            "title": "Add repo selector",
            "merged_at": "2026-04-12T13:00:00Z",
            "user": {"login": "ada"},
            "head": {"ref": "feature/repo-switcher", "sha": "abc123"},
            "base": {"ref": "main"},
        }
    ]

    payload = normalize_github_sync_payload(
        org_id="org-1",
        repo_full_name="obra/superpowers",
        default_branch="main",
        commits=commits,
        pulls=pulls,
    )

    assert payload["repo"] == "obra/superpowers"
    assert payload["commits"][0]["org_id"] == "org-1"
    assert payload["commits"][0]["repo"] == "obra/superpowers"
    assert payload["commits"][0]["sha"] == "abc123"
    assert payload["commits"][0]["pr_number"] == 17
    assert payload["commits"][0]["branch"] == "main"
    assert payload["commits"][0]["message"] == "feat: add repo selector"
    assert payload["estimates"][0]["org_id"] == "org-1"
    assert payload["estimates"][0]["repo"] == "obra/superpowers"
    assert payload["estimates"][0]["pr_number"] == 17


def test_fetch_repo_metadata_falls_back_to_gh_cli_when_http_repo_lookup_404s(monkeypatch):
    request = httpx.Request("GET", "https://api.github.com/repos/optimis-labs/optimis")
    response = httpx.Response(404, request=request)

    def fail_http(*_args, **_kwargs):
        raise httpx.HTTPStatusError("not found", request=request, response=response)

    monkeypatch.setattr(github_sync.settings, "github_token", "")
    monkeypatch.setattr(github_sync.httpx, "get", fail_http)
    monkeypatch.setattr(
        github_sync.subprocess,
        "run",
        lambda *_args, **_kwargs: subprocess.CompletedProcess(
            args=["gh", "api"],
            returncode=0,
            stdout=json.dumps({"full_name": "optimis-labs/optimis", "default_branch": "main"}),
            stderr="",
        ),
    )

    metadata = github_sync.fetch_repo_metadata("optimis-labs/optimis")

    assert metadata["full_name"] == "optimis-labs/optimis"
    assert metadata["default_branch"] == "main"


def test_gh_cli_get_uses_get_method_with_query_fields(monkeypatch):
    captured = {}

    def fake_run(cmd, **_kwargs):
        captured["cmd"] = cmd
        return subprocess.CompletedProcess(
            args=cmd,
            returncode=0,
            stdout=json.dumps([]),
            stderr="",
        )

    monkeypatch.setattr(github_sync.subprocess, "run", fake_run)

    github_sync._gh_cli_get(
        "repos/optimis-labs/optimis/commits",
        {"sha": "main", "per_page": 5},
    )

    assert captured["cmd"][:4] == ["gh", "api", "-X", "GET"]
