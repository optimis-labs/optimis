from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.cost import ServiceCostSummary, ServiceCostDetail

router = APIRouter(tags=["costs"])


def _parse_range(range_str: str) -> int:
    if range_str == "all":
        return 3650
    if range_str.endswith("d") and range_str[:-1].isdigit():
        return int(range_str[:-1])
    return 30


def _account_ids_for_org(db: Client, org_id: str) -> list[str]:
    res = (
        db.table("connected_aws_accounts")
        .select("aws_account_id")
        .eq("org_id", org_id)
        .eq("status", "active")
        .execute()
    )
    return [r["aws_account_id"] for r in (res.data or [])]


@router.get("/costs", response_model=list[ServiceCostSummary])
def costs_overview(
    repo: str | None = Query(None),
    time_range: str = Query("30d", alias="range"),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    """Group real resource_costs by service_tag (or service_code fallback)
    for any AWS account in this org. The `repo` param is currently ignored
    pending Sprint 2's services-to-repos mapping UI."""
    days = _parse_range(time_range)
    today = date.today()
    period_start = today - timedelta(days=days)
    prev_start = period_start - timedelta(days=days)

    accounts = _account_ids_for_org(db, org_id)
    if not accounts:
        return []

    def _fetch(start: date, end: date | None):
        q = (
            db.table("resource_costs")
            .select("service_tag,service_code,cost_usd,hour")
            .in_("account_id", accounts)
            .gte("hour", f"{start}T00:00:00Z")
        )
        if end:
            q = q.lt("hour", f"{end}T00:00:00Z")
        return q.execute().data or []

    cur_rows = _fetch(period_start, None)
    prev_rows = _fetch(prev_start, period_start)

    def _key(r):
        return r.get("service_tag") or r.get("service_code") or "unknown"

    cur_by_key: dict[str, list] = {}
    prev_by_key: dict[str, list] = {}
    for r in cur_rows:
        cur_by_key.setdefault(_key(r), []).append(r)
    for r in prev_rows:
        prev_by_key.setdefault(_key(r), []).append(r)

    out = []
    for key, rows in cur_by_key.items():
        cur_total = sum(float(r["cost_usd"]) for r in rows)
        prev_total = sum(float(r["cost_usd"]) for r in prev_by_key.get(key, []))
        pct = ((cur_total - prev_total) / prev_total * 100) if prev_total else 0.0

        daily: dict[str, float] = {}
        for r in rows:
            d = r["hour"][:10]
            daily[d] = daily.get(d, 0.0) + float(r["cost_usd"])
        sparkline = [daily.get(str(period_start + timedelta(days=i)), 0.0) for i in range(days)]

        out.append(ServiceCostSummary(
            service_id=key,
            service_name=key,
            team="—",
            total_usd=round(cur_total, 4),
            prev_total_usd=round(prev_total, 4),
            pct_change=round(pct, 1),
            sparkline=sparkline,
        ))

    out.sort(key=lambda s: s.total_usd, reverse=True)
    return out


@router.get("/costs/{service_id}", response_model=ServiceCostDetail)
def service_cost_detail(
    service_id: str,
    repo: str | None = Query(None),
    time_range: str = Query("30d", alias="range"),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    days = _parse_range(time_range)
    today = date.today()
    period_start = today - timedelta(days=days)

    accounts = _account_ids_for_org(db, org_id)
    if not accounts:
        raise HTTPException(404, "No AWS account connected")

    rows = (
        db.table("resource_costs")
        .select("resource_id,cost_usd,hour,service_tag,service_code")
        .in_("account_id", accounts)
        .gte("hour", f"{period_start}T00:00:00Z")
        .execute()
        .data or []
    )
    rows = [r for r in rows if (r.get("service_tag") or r.get("service_code") or "unknown") == service_id]

    if not rows:
        raise HTTPException(404, "Service not found")

    daily: dict[str, float] = {}
    by_resource: dict[str, float] = {}
    for r in rows:
        d = r["hour"][:10]
        daily[d] = daily.get(d, 0.0) + float(r["cost_usd"])
        rid = r["resource_id"] or "unknown"
        by_resource[rid] = by_resource.get(rid, 0.0) + float(r["cost_usd"])

    time_series = [{"date": d, "amount_usd": v} for d, v in sorted(daily.items())]
    resource_breakdown = [{"resource_type": k, "total_usd": round(v, 4)} for k, v in by_resource.items()]

    return ServiceCostDetail(
        service_id=service_id,
        service_name=service_id,
        time_series=time_series,
        resource_breakdown=resource_breakdown,
        cost_baseline=None,
    )
