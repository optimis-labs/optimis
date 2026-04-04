from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.pr_estimate import PREstimate
from app.models.service_change import ServiceChange
from app.models.commit import Commit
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
    db: Session = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    service_estimates, total_delta, gate_status = estimate_services(
        db, body.changed_files, body.threshold_pct
    )

    # Upsert PR estimate record
    existing = (
        db.query(PREstimate)
        .filter(PREstimate.repo == body.repo, PREstimate.pr_number == body.pr_number)
        .first()
    )
    if existing:
        existing.total_delta_usd = total_delta
        existing.gate_status = gate_status
        existing.estimated_at = datetime.now(timezone.utc)
    else:
        record = PREstimate(
            repo=body.repo,
            pr_number=body.pr_number,
            total_delta_usd=total_delta,
            gate_status=gate_status,
        )
        db.add(record)
    db.commit()

    return EstimateResponse(
        repo=body.repo,
        pr_number=body.pr_number,
        total_delta_usd=total_delta,
        gate_status=gate_status,
        services=service_estimates,
        estimated_at=datetime.now(timezone.utc),
    )


@router.get("/estimates", response_model=list[PREstimateOut])
def list_estimates(repo: str | None = Query(None), db: Session = Depends(get_db)):
    q = db.query(PREstimate)
    if repo:
        q = q.filter(PREstimate.repo == repo)
    return q.order_by(PREstimate.estimated_at.desc()).limit(100).all()
