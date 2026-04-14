from datetime import datetime, timezone
import subprocess

import httpx
from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org, get_github_token
from app.database import get_db
from app.schemas.github_sync import RepoSyncResult
from app.schemas.repo import ConnectRepoRequest, ConnectedRepoOut
from app.services.github_sync import sync_connected_repo

router = APIRouter(tags=["repos"])


def _raise_github_sync_failure(repo_full_name: str, exc: Exception) -> None:
    detail = ""
    if isinstance(exc, subprocess.CalledProcessError):
        detail = exc.stderr or exc.stdout or str(exc)
    else:
        detail = str(exc)
    raise HTTPException(502, f"GitHub sync failed for '{repo_full_name}': {detail}") from exc


def build_virtual_demo_repo(org_id: str) -> ConnectedRepoOut:
    return ConnectedRepoOut(
        id=0,
        org_id=org_id,
        github_full_name="acme/backend",
        github_default_branch="main",
        connected_at=datetime.now(timezone.utc).isoformat(),
        is_demo=True,
    )


@router.get("/repos", response_model=list[ConnectedRepoOut])
def list_repos(org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").select("*").eq("org_id", org_id).order("connected_at", desc=True).execute()
    rows = [build_virtual_demo_repo(org_id).model_dump()]
    rows.extend(res.data)
    return rows


@router.post("/repos", response_model=ConnectedRepoOut, status_code=201)
def connect_repo(body: ConnectRepoRequest, org_id: str = Depends(get_current_org), db: Client = Depends(get_db), github_token: str | None = Depends(get_github_token)):
    exists = (
        db.table("connected_repos")
        .select("id")
        .eq("org_id", org_id)
        .eq("github_full_name", body.github_full_name)
        .maybe_single()
        .execute()
    )
    exists_data = exists.data if exists else None
    if exists_data:
        raise HTTPException(409, f"Repo '{body.github_full_name}' already connected")
    res = db.table("connected_repos").insert({
        "org_id": org_id,
        "github_full_name": body.github_full_name,
        "github_default_branch": body.default_branch,
    }).execute()
    try:
        sync_connected_repo(db, org_id, body.github_full_name, body.default_branch, github_token=github_token)
    except (httpx.HTTPError, subprocess.CalledProcessError) as exc:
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
    if repo_id == 0:
        result = sync_connected_repo(db, org_id, "acme/backend", "main")
        return result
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
        # Surface the real error to the client rather than collapsing to a
        # generic 500 — makes it possible to debug from the browser console.
        import traceback
        raise HTTPException(
            500,
            f"sync_connected_repo crashed: {type(exc).__name__}: {exc}\n{traceback.format_exc()}",
        ) from exc


@router.delete("/repos/{repo_id}", status_code=204)
def disconnect_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").delete().eq("id", repo_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Repo not found")
