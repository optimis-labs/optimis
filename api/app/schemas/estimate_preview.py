from datetime import datetime
from pydantic import BaseModel

from app.schemas.estimate import ServiceEstimate


class EstimatePreviewRequest(BaseModel):
    repo: str
    changed_files: list[dict]  # [{path, change_type}]
    threshold_pct: float = 10.0


class EstimatePreviewResponse(BaseModel):
    total_delta_usd: float
    gate_status: str  # pass/fail
    services: list[ServiceEstimate]
    estimated_at: datetime
