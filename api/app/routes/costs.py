from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.cost import ServiceCostSummary, ServiceCostDetail
from app.services.demo_data import _repo_slug

router = APIRouter(tags=["costs"])


def _parse_range(range_str: str) -> int:
    if range_str.endswith("d"):
        return int(range_str[:-1])
    return 30


@router.get("/costs", response_model=list[ServiceCostSummary])
def costs_overview(repo: str = Query(...), time_range: str = Query("30d", alias="range"), db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    days = _parse_range(time_range)
    today = date.today()
    period_start = today - timedelta(days=days)
    prev_start = period_start - timedelta(days=days)

    prefix = f"demo::{org_id}::{_repo_slug(repo)}::"
    services = db.table("services").select("*").eq("org_id", org_id).like("id", f"{prefix}%").execute().data
    result = []

    for svc in services:
        current_rows = (
            db.table("cost_records")
            .select("amount_usd, date")
            .eq("service_id", svc["id"])
            .gte("date", str(period_start))
            .execute()
            .data
        )
        current_total = sum(float(r["amount_usd"]) for r in current_rows)

        prev_rows = (
            db.table("cost_records")
            .select("amount_usd")
            .eq("service_id", svc["id"])
            .gte("date", str(prev_start))
            .lt("date", str(period_start))
            .execute()
            .data
        )
        prev_total = sum(float(r["amount_usd"]) for r in prev_rows)

        pct_change = ((current_total - prev_total) / prev_total * 100) if prev_total else 0.0

        daily: dict[str, float] = {}
        for r in current_rows:
            daily[r["date"]] = daily.get(r["date"], 0.0) + float(r["amount_usd"])
        sparkline = [
            daily.get(str(period_start + timedelta(days=i)), 0.0) for i in range(days)
        ]

        result.append(
            ServiceCostSummary(
                service_id=svc["id"],
                service_name=svc["name"],
                team=svc["team"],
                total_usd=current_total,
                prev_total_usd=prev_total,
                pct_change=round(pct_change, 1),
                sparkline=sparkline,
            )
        )

    return result


@router.get("/costs/{service_id}", response_model=ServiceCostDetail)
def service_cost_detail(
    service_id: str,
    repo: str = Query(...),
    time_range: str = Query("30d", alias="range"),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    expected_prefix = f"demo::{org_id}::{_repo_slug(repo)}::"
    if not service_id.startswith(expected_prefix):
        raise HTTPException(404, "Service not found")
    svc = db.table("services").select("*").eq("id", service_id).eq("org_id", org_id).maybe_single().execute()
    if not svc.data:
        raise HTTPException(404, "Service not found")
    svc = svc.data

    days = _parse_range(time_range)
    today = date.today()
    period_start = today - timedelta(days=days)

    rows = (
        db.table("cost_records")
        .select("date, amount_usd, resource_type")
        .eq("service_id", service_id)
        .gte("date", str(period_start))
        .order("date")
        .execute()
        .data
    )

    daily: dict[str, float] = {}
    for r in rows:
        daily[r["date"]] = daily.get(r["date"], 0.0) + float(r["amount_usd"])
    time_series = [{"date": d, "amount_usd": v} for d, v in sorted(daily.items())]

    by_resource: dict[str, float] = {}
    for r in rows:
        by_resource[r["resource_type"]] = by_resource.get(r["resource_type"], 0.0) + float(r["amount_usd"])
    resource_breakdown = [{"resource_type": k, "total_usd": v} for k, v in by_resource.items()]

    return ServiceCostDetail(
        service_id=svc["id"],
        service_name=svc["name"],
        time_series=time_series,
        resource_breakdown=resource_breakdown,
        cost_baseline=float(svc["cost_baseline"]) if svc.get("cost_baseline") else None,
    )
