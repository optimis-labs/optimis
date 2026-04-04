from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from supabase import Client

from app.config import settings
from app.database import get_db

router = APIRouter(tags=["ingest"])
bearer = HTTPBearer(auto_error=False)


def _verify_api_key(creds: HTTPAuthorizationCredentials | None = Security(bearer)):
    if creds is None or creds.credentials != settings.api_key:
        raise HTTPException(401, "Invalid or missing API key")
    return creds.credentials


class CostRecordIn(BaseModel):
    service_id: str
    date: date
    amount_usd: float
    resource_type: str
    usage_qty: float | None = None
    unit_cost: float | None = None


class IngestRequest(BaseModel):
    records: list[CostRecordIn]


class IngestResponse(BaseModel):
    upserted: int


@router.post("/ingest", response_model=IngestResponse)
def ingest_costs(
    body: IngestRequest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    records = [
        {**r.model_dump(), "date": str(r.date)}
        for r in body.records
    ]
    res = db.table("cost_records").upsert(
        records, on_conflict="service_id,date,resource_type"
    ).execute()
    return IngestResponse(upserted=len(res.data))
