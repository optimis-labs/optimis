"""
Estimation logic: compute cost delta for a set of changed files.
Uses billing baselines from the last 30 days.
"""
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.models.cost_record import CostRecord
from app.models.service import Service
from app.schemas.estimate import ServiceEstimate

INFRA_MULTIPLIER = 0.15   # infra changes estimated at 15% of baseline
APP_MULTIPLIER = 0.05     # application changes at 5%
CONFIG_MULTIPLIER = 0.02  # config changes at 2%
MIXED_MULTIPLIER = 0.08


def classify_change(paths: list[str]) -> str:
    infra_exts = {".tf", ".hcl", ".yaml", ".yml", ".json", ".dockerfile"}
    infra_dirs = {"infra", "terraform", "k8s", "helm", "deploy"}
    has_infra = any(
        any(p.lower().endswith(e) for e in infra_exts) or
        any(seg in p.lower() for seg in infra_dirs)
        for p in paths
    )
    has_app = any(
        p.lower().endswith((".py", ".ts", ".js", ".go", ".java", ".rs"))
        for p in paths
    )
    if has_infra and has_app:
        return "mixed"
    if has_infra:
        return "infra"
    if has_app:
        return "application"
    return "config"


def _get_30d_baseline(db: Session, service_id: str) -> float:
    today = date.today()
    start = today - timedelta(days=30)
    rows = db.query(CostRecord).filter(
        CostRecord.service_id == service_id,
        CostRecord.date >= start,
    ).all()
    return sum(float(r.amount_usd) for r in rows)


def estimate_services(
    db: Session,
    changed_files: list[dict],
    threshold_pct: float = 10.0,
) -> tuple[list[ServiceEstimate], float, str]:
    """
    Returns (service_estimates, total_delta_usd, gate_status).
    """
    file_paths = [f["path"] for f in changed_files]
    services = db.query(Service).all()

    estimates: list[ServiceEstimate] = []
    total_delta = 0.0

    for svc in services:
        repo_paths: list[str] = svc.repo_paths or []
        matched = [
            p for p in file_paths
            if any(p.startswith(pattern.rstrip("*").rstrip("/")) for pattern in repo_paths)
        ]
        if not matched:
            continue

        change_type = classify_change(matched)
        multiplier = {
            "infra": INFRA_MULTIPLIER,
            "application": APP_MULTIPLIER,
            "config": CONFIG_MULTIPLIER,
            "mixed": MIXED_MULTIPLIER,
        }[change_type]

        baseline = _get_30d_baseline(db, svc.id)
        delta = round(baseline * multiplier, 2)
        confidence = "high" if baseline > 0 else "low"

        estimates.append(ServiceEstimate(
            service_id=svc.id,
            service_name=svc.name,
            delta_usd=delta,
            confidence=confidence,
            method=f"baseline_pct ({multiplier*100:.0f}% of 30d billing)",
        ))
        total_delta += delta

    # Gate: fail if any service exceeds threshold_pct of its baseline
    gate_status = "pass"
    for svc_est in estimates:
        svc = db.get(Service, svc_est.service_id)
        baseline = float(svc.cost_baseline) if svc and svc.cost_baseline else 0
        if baseline > 0 and (svc_est.delta_usd / baseline * 100) > threshold_pct:
            gate_status = "fail"
            break

    return estimates, round(total_delta, 2), gate_status
