from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.config import settings
from app.database import get_db
from app.models.cost_record import CostRecord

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
    inserted: int
    updated: int


@router.post("/ingest", response_model=IngestResponse)
def ingest_costs(
    body: IngestRequest,
    db: Session = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    inserted = 0
    updated = 0

    for rec in body.records:
        existing = (
            db.query(CostRecord)
            .filter(
                CostRecord.service_id == rec.service_id,
                CostRecord.date == rec.date,
                CostRecord.resource_type == rec.resource_type,
            )
            .first()
        )
        if existing:
            existing.amount_usd = rec.amount_usd
            existing.usage_qty = rec.usage_qty
            existing.unit_cost = rec.unit_cost
            updated += 1
        else:
            cr = CostRecord(**rec.model_dump())
            db.add(cr)
            inserted += 1

    db.commit()
    return IngestResponse(inserted=inserted, updated=updated)
