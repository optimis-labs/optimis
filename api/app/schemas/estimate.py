from datetime import datetime
from pydantic import BaseModel


class EstimateRequest(BaseModel):
    repo: str
    pr_number: int
    base_sha: str
    head_sha: str
    changed_files: list[dict]  # [{path, change_type}]
    threshold_pct: float = 10.0


class ServiceEstimate(BaseModel):
    service_id: str
    service_name: str
    delta_usd: float
    confidence: str
    method: str


class EstimateResponse(BaseModel):
    repo: str
    pr_number: int
    total_delta_usd: float
    gate_status: str  # pass/fail
    services: list[ServiceEstimate]
    estimated_at: datetime


class PREstimateOut(BaseModel):
    id: int
    repo: str
    pr_number: int
    total_delta_usd: float | None
    gate_status: str
    comment_posted: bool
    estimated_at: datetime
    actual_delta_usd: float | None

    model_config = {"from_attributes": True}
