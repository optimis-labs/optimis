"""
Estimation logic: compute cost delta for a set of changed files.
Uses billing baselines from the last 30 days.
"""
from datetime import date, timedelta

from supabase import Client

from app.schemas.estimate import ServiceEstimate

INFRA_MULTIPLIER = 0.15
APP_MULTIPLIER = 0.05
CONFIG_MULTIPLIER = 0.02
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


def _get_30d_baseline(db: Client, service_id: str) -> float:
    start = str(date.today() - timedelta(days=30))
    rows = (
        db.table("cost_records")
        .select("amount_usd")
        .eq("service_id", service_id)
        .gte("date", start)
        .execute()
        .data
    )
    return sum(float(r["amount_usd"]) for r in rows)


def estimate_services(
    db: Client,
    changed_files: list[dict],
    threshold_pct: float = 10.0,
) -> tuple[list[ServiceEstimate], float, str]:
    file_paths = [f["path"] for f in changed_files]
    services = db.table("services").select("*").execute().data

    estimates: list[ServiceEstimate] = []
    total_delta = 0.0

    for svc in services:
        repo_paths: list[str] = svc.get("repo_paths") or []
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

        baseline = _get_30d_baseline(db, svc["id"])
        delta = round(baseline * multiplier, 2)
        confidence = "high" if baseline > 0 else "low"

        estimates.append(ServiceEstimate(
            service_id=svc["id"],
            service_name=svc["name"],
            delta_usd=delta,
            confidence=confidence,
            method=f"baseline_pct ({multiplier*100:.0f}% of 30d billing)",
        ))
        total_delta += delta

    gate_status = "pass"
    for svc_est in estimates:
        svc = next((s for s in services if s["id"] == svc_est.service_id), None)
        baseline = float(svc["cost_baseline"]) if svc and svc.get("cost_baseline") else 0
        if baseline > 0 and (svc_est.delta_usd / baseline * 100) > threshold_pct:
            gate_status = "fail"
            break

    return estimates, round(total_delta, 2), gate_status
