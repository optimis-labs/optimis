from fastapi import APIRouter, Depends
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.demo import DemoLoadResponse, DemoStatusResponse
from app.services.demo_data import DEMO_REPO, load_demo_data

router = APIRouter(tags=["demo"])


@router.get("/demo/status", response_model=DemoStatusResponse)
def demo_status(db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    services = db.table("services").select("id", count="exact").eq("org_id", org_id).execute()
    repos = (
        db.table("connected_repos")
        .select("id", count="exact")
        .eq("org_id", org_id)
        .eq("github_full_name", DEMO_REPO)
        .execute()
    )
    service_count = services.count or 0
    repo_count = repos.count or 0
    return DemoStatusResponse(
        loaded=service_count > 0,
        services=service_count,
        repos=repo_count,
    )


@router.post("/demo/load", response_model=DemoLoadResponse)
def load_demo(db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    return DemoLoadResponse(**load_demo_data(db, org_id))
