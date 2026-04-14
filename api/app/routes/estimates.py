from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import Client

from app.auth import get_current_org
from app.config import settings
from app.database import get_db
from app.schemas.estimate import EstimateRequest, EstimateResponse, PREstimateOut
from app.services.estimation import estimate_services

router = APIRouter(tags=["estimates"])
bearer = HTTPBearer(auto_error=False)


def _verify_api_key(creds: HTTPAuthorizationCredentials | None = Security(bearer)):
    if creds is None or creds.credentials != settings.api_key:
        raise HTTPException(401, "Invalid or missing API key")
    return creds.credentials


@router.post("/estimate", response_model=EstimateResponse)
def estimate(
    body: EstimateRequest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    service_estimates, total_delta, gate_status = estimate_services(
        db, body.changed_files, body.threshold_pct
    )

    # Delete-then-insert avoids coupling to the unique-constraint name
    # (migration 003 renamed it from uq_pr_estimates to uq_pr_estimates_org).
    existing = (
        db.table("pr_estimates")
        .select("id")
        .is_("org_id", "null")
        .eq("repo", body.repo)
        .eq("pr_number", body.pr_number)
        .execute()
        .data
    )
    if existing:
        db.table("pr_estimates").delete().in_("id", [row["id"] for row in existing]).execute()
    db.table("pr_estimates").insert(
        {
            "org_id": None,
            "repo": body.repo,
            "pr_number": body.pr_number,
            "total_delta_usd": total_delta,
            "gate_status": gate_status,
            "estimated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).execute()

    return EstimateResponse(
        repo=body.repo,
        pr_number=body.pr_number,
        total_delta_usd=total_delta,
        gate_status=gate_status,
        services=service_estimates,
        estimated_at=datetime.now(timezone.utc),
    )


@router.get("/estimates", response_model=list[PREstimateOut])
def list_estimates(repo: str = Query(...), db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    res = db.table("pr_estimates").select("*").eq("org_id", org_id).eq("repo", repo).order("estimated_at", desc=True).limit(100).execute()
    return res.data
