from datetime import date, timedelta
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.cost_record import CostRecord
from app.models.service import Service
from app.schemas.cost import ServiceCostSummary, ServiceCostDetail

router = APIRouter(tags=["costs"])


def _parse_range(range_str: str) -> int:
    """Return number of days from range string like '30d', '90d'."""
    if range_str.endswith("d"):
        return int(range_str[:-1])
    return 30


@router.get("/costs", response_model=list[ServiceCostSummary])
def costs_overview(range: str = Query("30d"), db: Session = Depends(get_db)):
    days = _parse_range(range)
    today = date.today()
    period_start = today - timedelta(days=days)
    prev_start = period_start - timedelta(days=days)

    services = db.query(Service).all()
    result = []

    for svc in services:
        # Current period total
        current_rows = (
            db.query(CostRecord)
            .filter(CostRecord.service_id == svc.id, CostRecord.date >= period_start)
            .all()
        )
        current_total = sum(float(r.amount_usd) for r in current_rows)

        # Previous period total
        prev_rows = (
            db.query(CostRecord)
            .filter(
                CostRecord.service_id == svc.id,
                CostRecord.date >= prev_start,
                CostRecord.date < period_start,
            )
            .all()
        )
        prev_total = sum(float(r.amount_usd) for r in prev_rows)

        pct_change = ((current_total - prev_total) / prev_total * 100) if prev_total else 0.0

        # Sparkline: daily totals for current period
        daily = {}
        for r in current_rows:
            daily[r.date] = daily.get(r.date, 0.0) + float(r.amount_usd)
        sparkline = [daily.get(period_start + timedelta(days=i), 0.0) for i in range(days)]

        result.append(
            ServiceCostSummary(
                service_id=svc.id,
                service_name=svc.name,
                team=svc.team,
                total_usd=current_total,
                prev_total_usd=prev_total,
                pct_change=round(pct_change, 1),
                sparkline=sparkline,
            )
        )

    return result


@router.get("/costs/{service_id}", response_model=ServiceCostDetail)
def service_cost_detail(service_id: str, range: str = Query("30d"), db: Session = Depends(get_db)):
    svc = db.get(Service, service_id)
    if not svc:
        from fastapi import HTTPException
        raise HTTPException(404, "Service not found")

    days = _parse_range(range)
    today = date.today()
    period_start = today - timedelta(days=days)

    rows = (
        db.query(CostRecord)
        .filter(CostRecord.service_id == service_id, CostRecord.date >= period_start)
        .order_by(CostRecord.date)
        .all()
    )

    # Time series: aggregate by date
    daily: dict[date, float] = {}
    for r in rows:
        daily[r.date] = daily.get(r.date, 0.0) + float(r.amount_usd)
    time_series = [{"date": str(d), "amount_usd": v} for d, v in sorted(daily.items())]

    # Resource breakdown
    by_resource: dict[str, float] = {}
    for r in rows:
        by_resource[r.resource_type] = by_resource.get(r.resource_type, 0.0) + float(r.amount_usd)
    resource_breakdown = [{"resource_type": k, "total_usd": v} for k, v in by_resource.items()]

    return ServiceCostDetail(
        service_id=svc.id,
        service_name=svc.name,
        time_series=time_series,
        resource_breakdown=resource_breakdown,
        cost_baseline=float(svc.cost_baseline) if svc.cost_baseline else None,
    )
