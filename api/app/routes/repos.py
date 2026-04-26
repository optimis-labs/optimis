from datetime import datetime, timezone
import subprocess

import httpx
from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org, get_github_token
from app.database import get_db
from app.schemas.github_sync import RepoSyncResult
from app.schemas.repo import ConnectRepoRequest, ConnectedRepoOut
from app.services.github_sync import sync_connected_repo, _github_get

router = APIRouter(tags=["repos"])


def _raise_github_sync_failure(repo_full_name: str, exc: Exception) -> None:
    detail = ""
    if isinstance(exc, subprocess.CalledProcessError):
        detail = exc.stderr or exc.stdout or str(exc)
    else:
        detail = str(exc)
    raise HTTPException(502, f"GitHub sync failed for '{repo_full_name}': {detail}") from exc


@router.get("/repos", response_model=list[ConnectedRepoOut])
def list_repos(org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").select("*").eq("org_id", org_id).order("connected_at", desc=True).execute()
    return res.data


@router.post("/repos", response_model=ConnectedRepoOut, status_code=201)
def connect_repo(body: ConnectRepoRequest, org_id: str = Depends(get_current_org), db: Client = Depends(get_db), github_token: str | None = Depends(get_github_token)):
    # Globally unique: a GitHub repo can only be connected to one Optimis org.
    # Prevents `_lookup_org_id_for_repo` ambiguity when ingest events arrive.
    existing = (
        db.table("connected_repos")
        .select("id,org_id")
        .eq("github_full_name", body.github_full_name)
        .limit(1)
        .execute()
        .data
    )
    if existing:
        if existing[0]["org_id"] == org_id:
            raise HTTPException(409, f"Repo '{body.github_full_name}' already connected")
        raise HTTPException(
            409,
            f"Repo '{body.github_full_name}' is already connected to another Optimis organization. "
            "Each repo can only be connected to one organization at a time.",
        )
    res = db.table("connected_repos").insert({
        "org_id": org_id,
        "github_full_name": body.github_full_name,
        "github_default_branch": body.default_branch,
    }).execute()
    inserted_id = res.data[0]["id"]
    try:
        sync_connected_repo(db, org_id, body.github_full_name, body.default_branch, github_token=github_token)
    except (httpx.HTTPError, subprocess.CalledProcessError) as exc:
        db.table("connected_repos").delete().eq("id", inserted_id).execute()
        _raise_github_sync_failure(body.github_full_name, exc)
    connected = (
        db.table("connected_repos")
        .select("*")
        .eq("org_id", org_id)
        .eq("github_full_name", body.github_full_name)
        .single()
        .execute()
    )
    return connected.data


@router.post("/repos/{repo_id}/sync", response_model=RepoSyncResult)
def sync_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db), github_token: str | None = Depends(get_github_token)):
    repo = (
        db.table("connected_repos")
        .select("*")
        .eq("id", repo_id)
        .eq("org_id", org_id)
        .maybe_single()
        .execute()
    )
    repo_data = repo.data if repo else None
    if not repo_data:
        raise HTTPException(404, "Repo not found")
    try:
        return sync_connected_repo(
            db,
            org_id,
            repo_data["github_full_name"],
            repo_data.get("github_default_branch") or "main",
            github_token=github_token,
        )
    except (httpx.HTTPError, subprocess.CalledProcessError) as exc:
        _raise_github_sync_failure(repo_data["github_full_name"], exc)
    except Exception as exc:
        import traceback
        raise HTTPException(
            500,
            f"sync_connected_repo crashed: {type(exc).__name__}: {exc}\n{traceback.format_exc()}",
        ) from exc


@router.get("/repos/available")
def list_available_repos(
    org_id: str = Depends(get_current_org),
    db: Client = Depends(get_db),
    github_token: str | None = Depends(get_github_token),
):
    """GitHub repos the authed user can access, minus already-connected.

    Note: requires GitHub OAuth scope `public_repo` (Supabase default).
    To list private repos, add `repo` scope in Supabase Auth → GitHub provider.
    """
    if not github_token:
        raise HTTPException(401, "GitHub OAuth token missing — re-authenticate.")

    out: list[dict] = []
    for page in range(1, 4):
        page_rows = _github_get(
            "user/repos",
            {"sort": "updated", "per_page": 100, "page": page,
             "affiliation": "owner,collaborator,organization_member"},
            token=github_token,
        )
        if not page_rows:
            break
        out.extend(page_rows)
        if len(page_rows) < 100:
            break

    connected = (
        db.table("connected_repos")
        .select("github_full_name")
        .eq("org_id", org_id)
        .execute()
        .data or []
    )
    connected_set = {r["github_full_name"] for r in connected}

    return [
        {
            "full_name": r["full_name"],
            "default_branch": r.get("default_branch") or "main",
            "private": r.get("private", False),
            "description": r.get("description"),
            "owner_login": r.get("owner", {}).get("login"),
            "owner_avatar_url": r.get("owner", {}).get("avatar_url"),
            "stargazers_count": r.get("stargazers_count", 0),
            "updated_at": r.get("updated_at"),
        }
        for r in out if r["full_name"] not in connected_set
    ]


@router.get("/aws/status")
def aws_status(org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = (
        db.table("connected_aws_accounts")
        .select("id", count="exact")
        .eq("org_id", org_id)
        .eq("status", "active")
        .execute()
    )
    return {"connected": (res.count or 0) > 0}


@router.delete("/repos/{repo_id}", status_code=204)
def disconnect_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").delete().eq("id", repo_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Repo not found")
