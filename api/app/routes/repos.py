import httpx
from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.github_sync import RepoSyncResult
from app.schemas.repo import ConnectRepoRequest, ConnectedRepoOut
from app.services.github_sync import sync_connected_repo

router = APIRouter(tags=["repos"])


@router.get("/repos", response_model=list[ConnectedRepoOut])
def list_repos(org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").select("*").eq("org_id", org_id).order("connected_at", desc=True).execute()
    return res.data


@router.post("/repos", response_model=ConnectedRepoOut, status_code=201)
def connect_repo(body: ConnectRepoRequest, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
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
        sync_connected_repo(db, org_id, body.github_full_name, body.default_branch)
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"GitHub sync failed for '{body.github_full_name}': {exc}") from exc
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
def sync_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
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
        )
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"GitHub sync failed for '{repo_data['github_full_name']}': {exc}") from exc


@router.delete("/repos/{repo_id}", status_code=204)
def disconnect_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").delete().eq("id", repo_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Repo not found")
