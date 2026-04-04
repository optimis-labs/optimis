from datetime import date
from pydantic import BaseModel


class CostRecordOut(BaseModel):
    id: int
    service_id: str
    date: date
    amount_usd: float
    resource_type: str
    usage_qty: float | None
    unit_cost: float | None

    model_config = {"from_attributes": True}


class ServiceCostSummary(BaseModel):
    service_id: str
    service_name: str
    team: str
    total_usd: float
    prev_total_usd: float
    pct_change: float
    sparkline: list[float]  # last 30 daily totals


class ServiceCostDetail(BaseModel):
    service_id: str
    service_name: str
    time_series: list[dict]  # [{date, amount_usd}]
    resource_breakdown: list[dict]  # [{resource_type, total_usd}]
    cost_baseline: float | None
