from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from typing import Any

import httpx

from app.config import settings
from app.schemas.github_sync import RepoSyncResult


def _github_headers(token: str | None = None) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "optimis-mvp",
    }
    effective_token = token or settings.github_token
    if effective_token:
        headers["Authorization"] = f"Bearer {effective_token}"
    return headers


def _gh_cli_get(path: str, params: dict[str, Any] | None = None) -> Any:
    cmd = ["gh", "api", "-X", "GET", path]
    for key, value in (params or {}).items():
        cmd.extend(["-f", f"{key}={value}"])
    result = subprocess.run(cmd, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def _github_get(
    path: str,
    params: dict[str, Any] | None = None,
    token: str | None = None,
    *,
    allow_cli_fallback: bool = False,
) -> Any:
    url = f"https://api.github.com/{path}"
    effective_token = token or settings.github_token
    try:
        response = httpx.get(
            url,
            params=params,
            headers=_github_headers(effective_token),
            timeout=20.0,
        )
        response.raise_for_status()
        return response.json()
    except httpx.HTTPStatusError as exc:
        if effective_token or not allow_cli_fallback:
            raise
        try:
            return _gh_cli_get(path, params)
        except FileNotFoundError:
            raise exc


def fetch_repo_metadata(repo_full_name: str, token: str | None = None) -> dict[str, Any]:
    return _github_get(f"repos/{repo_full_name}", token=token, allow_cli_fallback=True)


def resolve_default_branch(repo_full_name: str, configured_branch: str, token: str | None = None) -> str:
    metadata = fetch_repo_metadata(repo_full_name, token=token)
    return metadata.get("default_branch") or configured_branch


def fetch_repo_commits(repo_full_name: str, default_branch: str, limit: int = 50, token: str | None = None) -> list[dict[str, Any]]:
    return _github_get(
        f"repos/{repo_full_name}/commits",
        {"sha": default_branch, "per_page": limit},
        token=token,
    )


def fetch_repo_pulls(repo_full_name: str, limit: int = 25, token: str | None = None) -> list[dict[str, Any]]:
    pulls = _github_get(
        f"repos/{repo_full_name}/pulls",
        {"state": "closed", "sort": "updated", "direction": "desc", "per_page": limit},
        token=token,
    )
    return [pull for pull in pulls if pull.get("merged_at")]


def normalize_github_sync_payload(
    org_id: str,
    repo_full_name: str,
    default_branch: str,
    commits: list[dict[str, Any]],
    pulls: list[dict[str, Any]],
) -> dict[str, Any]:
    pull_by_head_sha = {
        pull["head"]["sha"]: pull
        for pull in pulls
        if pull.get("head", {}).get("sha")
    }

    normalized_commits: list[dict[str, Any]] = []
    normalized_estimates_by_number: dict[int, dict[str, Any]] = {
        pull["number"]: {
            "org_id": org_id,
            "repo": repo_full_name,
            "pr_number": pull["number"],
            "total_delta_usd": None,
            "gate_status": "pass",
            "comment_posted": False,
            "actual_delta_usd": None,
            "estimated_at": pull.get("merged_at"),
        }
        for pull in pulls
    }

    for row in commits:
        sha = row["sha"]
        commit = row["commit"]
        pull = pull_by_head_sha.get(sha)
        author = row.get("author") or {}
        commit_author = commit.get("author") or {}
        normalized_commits.append(
            {
                "sha": sha,
                "org_id": org_id,
                "author": author.get("login") or commit_author.get("name") or "unknown",
                "repo": repo_full_name,
                "branch": default_branch,
                "pr_number": pull["number"] if pull else None,
                "merged_at": pull.get("merged_at") if pull else commit_author.get("date"),
                "message": commit["message"].splitlines()[0],
            }
        )

    return {
        "repo": repo_full_name,
        "commits": normalized_commits,
        "estimates": list(normalized_estimates_by_number.values()),
    }


def _persist_github_data(
    db: Any,
    org_id: str,
    repo_full_name: str,
    default_branch: str,
    commits: list[dict[str, Any]],
    estimates: list[dict[str, Any]],
) -> None:
    if commits:
        db.table("commits").upsert(commits).execute()
    if estimates:
        db.table("pr_estimates").delete().eq("org_id", org_id).eq("repo", repo_full_name).execute()
        db.table("pr_estimates").insert(estimates).execute()
    db.table("connected_repos").upsert(
        {"org_id": org_id, "github_full_name": repo_full_name, "github_default_branch": default_branch},
        on_conflict="org_id,github_full_name",
    ).execute()


def sync_connected_repo(db: Any, org_id: str, repo_full_name: str, default_branch: str, github_token: str | None = None) -> RepoSyncResult:
    try:
        commits = fetch_repo_commits(repo_full_name, default_branch, token=github_token)
    except httpx.HTTPStatusError as exc:
        if exc.response is not None and exc.response.status_code == 404:
            default_branch = resolve_default_branch(repo_full_name, default_branch, token=github_token)
            commits = fetch_repo_commits(repo_full_name, default_branch, token=github_token)
            db.table("connected_repos").update({"github_default_branch": default_branch}).eq("org_id", org_id).eq("github_full_name", repo_full_name).execute()
        else:
            raise
    pulls = fetch_repo_pulls(repo_full_name, token=github_token)
    payload = normalize_github_sync_payload(org_id, repo_full_name, default_branch, commits, pulls)
    _persist_github_data(db, org_id, repo_full_name, default_branch, payload["commits"], payload["estimates"])
    return RepoSyncResult(
        repo=repo_full_name,
        commits=len(payload["commits"]),
        estimates=len(payload["estimates"]),
        services=0,
        cost_records=0,
    )
