from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.repo import ConnectRepoRequest, ConnectedRepoOut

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
    if exists.data:
        raise HTTPException(409, f"Repo '{body.github_full_name}' already connected")
    res = db.table("connected_repos").insert({
        "org_id": org_id,
        "github_full_name": body.github_full_name,
        "github_default_branch": body.default_branch,
    }).execute()
    return res.data[0]


@router.delete("/repos/{repo_id}", status_code=204)
def disconnect_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").delete().eq("id", repo_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Repo not found")
