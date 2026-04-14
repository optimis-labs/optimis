"""
IDE preview endpoint: same estimation logic as /v1/estimate, but without
a pr_number requirement and without persisting to pr_estimates.

Used by the VS Code extension on file save (debounced).
"""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import Client

from app.config import settings
from app.database import get_db
from app.schemas.estimate_preview import EstimatePreviewRequest, EstimatePreviewResponse
from app.services.estimation import estimate_services

router = APIRouter(tags=["estimates"])
bearer = HTTPBearer(auto_error=False)


def _verify_api_key(creds: HTTPAuthorizationCredentials | None = Security(bearer)):
    if creds is None or creds.credentials != settings.api_key:
        raise HTTPException(401, "Invalid or missing API key")
    return creds.credentials


@router.post("/estimate/preview", response_model=EstimatePreviewResponse)
def estimate_preview(
    body: EstimatePreviewRequest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    service_estimates, total_delta, gate_status = estimate_services(
        db, body.changed_files, body.threshold_pct
    )

    return EstimatePreviewResponse(
        total_delta_usd=total_delta,
        gate_status=gate_status,
        services=service_estimates,
        estimated_at=datetime.now(timezone.utc),
    )
