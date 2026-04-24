"""Attribution engine tests (§4.4 pseudocode paths).

Each test sets up `rc_rows` (the window being attributed), `deploys`, and
`baselines`, calls `compute_attributions`, and asserts the resulting rows
match the expected method + confidence + bucket for the scenario.
"""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
from typing import Any

from app.services.attribution import (
    RC, DeployRow, build_baselines, compute_attributions,
)


# Sunday 2026-04-19 is the window start (UTC); pick hours deterministically.
WS = datetime(2026, 4, 19, 14, 0, tzinfo=timezone.utc)  # Sunday 14:00
RES = "arn:aws:ecs:us-east-1:acme:service/api-prod"
RDS = "arn:aws:rds:us-east-1:acme:db:warehouse-db"


def _baseline_from_flat(resource_id: str, hourly_cost: float) -> dict[tuple[str, int, int], float]:
    """Build a baseline map where every (dow, hour) bucket has the given cost."""
    hist: list[RC] = []
    # Two weeks of data at same hours so medians have ≥2 samples per bucket
    for d in range(14):
        for h in range(0, 24, 3):
            hist.append(RC(
                resource_id=resource_id,
                hour=WS - timedelta(days=14 - d, hours=-h),  # arbitrary; builds cover
                cost_usd=hourly_cost,
            ))
    return build_baselines(hist)


# ---------------------------------------------------------------------------
# Path 1: split_cost_allocation (HIGH)
# ---------------------------------------------------------------------------

def test_path1_split_cost_allocation_high():
    rc = [
        RC(RES, WS, cost_usd=10.0, commit_sha="sha_a", split_cost_usd=6.0),
        RC(RES, WS, cost_usd=10.0, commit_sha="sha_b", split_cost_usd=4.0),
    ]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    out = compute_attributions(rc, [], baselines)

    assert len(out) == 2
    methods = {a["method"] for a in out}
    assert methods == {"split_cost_allocation"}
    confidences = {a["confidence"] for a in out}
    assert confidences == {"HIGH"}
    buckets = {a["bucket"] for a in out}
    assert buckets == {"B"}
    shas = {a["commit_sha"] for a in out}
    assert shas == {"sha_a", "sha_b"}


# ---------------------------------------------------------------------------
# Path 2: iac_create (HIGH, bucket A)
# ---------------------------------------------------------------------------

def test_path2_iac_create_high():
    rc = [
        RC(RDS, WS, cost_usd=42.0),
    ]
    deploys = [
        DeployRow(
            commit_sha="infra_sha",
            deployed_at=WS - timedelta(hours=1),
            deployed_resources=[{"type": "rds_instance", "id": RDS, "region": "us-east-1", "account": "123"}],
            iac_changes=[{"action": "create", "resource_type": "aws_db_instance", "name": "warehouse"}],
        ),
    ]
    # No prior history → baseline falls back to 0
    out = compute_attributions(rc, deploys, {})

    assert len(out) == 1
    a = out[0]
    assert a["method"] == "iac_create"
    assert a["confidence"] == "HIGH"
    assert a["bucket"] == "A"
    assert a["commit_sha"] == "infra_sha"
    # Entire cost attributable while new
    assert a["cost_delta_usd"] == 42.0


# ---------------------------------------------------------------------------
# Path 3a: deploy_window_single (MEDIUM, bucket B)
# ---------------------------------------------------------------------------

def test_path3_single_deploy_medium():
    rc = [RC(RES, WS, cost_usd=18.0)]
    deploys = [
        DeployRow(
            commit_sha="code_sha",
            deployed_at=WS - timedelta(hours=1),
            deployed_resources=[{"type": "ecs_service", "id": RES, "region": "us-east-1", "account": "123"}],
            iac_changes=[],
        ),
    ]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    out = compute_attributions(rc, deploys, baselines)

    assert len(out) == 1
    a = out[0]
    assert a["method"] == "deploy_window_single"
    assert a["confidence"] == "MEDIUM"
    assert a["bucket"] == "B"
    assert a["commit_sha"] == "code_sha"
    assert a["cost_delta_usd"] == 8.0  # 18 - 10 baseline


# ---------------------------------------------------------------------------
# Path 3b: deploy_window_multiple (LOW, bucket ambiguous)
# ---------------------------------------------------------------------------

def test_path3_multi_deploy_low_ambiguous():
    rc = [RC(RES, WS, cost_usd=22.0)]
    deploys = [
        DeployRow(commit_sha="a", deployed_at=WS - timedelta(minutes=10),
                  deployed_resources=[{"id": RES, "type": "ecs_service", "region": "us-east-1", "account": "123"}],
                  iac_changes=[]),
        DeployRow(commit_sha="b", deployed_at=WS - timedelta(minutes=20),
                  deployed_resources=[{"id": RES, "type": "ecs_service", "region": "us-east-1", "account": "123"}],
                  iac_changes=[]),
        DeployRow(commit_sha="c", deployed_at=WS - timedelta(minutes=30),
                  deployed_resources=[{"id": RES, "type": "ecs_service", "region": "us-east-1", "account": "123"}],
                  iac_changes=[]),
    ]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    out = compute_attributions(rc, deploys, baselines)

    assert len(out) == 3
    assert {a["method"] for a in out} == {"deploy_window_multiple"}
    assert {a["confidence"] for a in out} == {"LOW"}
    assert {a["bucket"] for a in out} == {"ambiguous"}
    assert {a["commit_sha"] for a in out} == {"a", "b", "c"}
    # Even split of the $12 delta across 3 deploys
    assert all(a["cost_delta_usd"] == 4.0 for a in out)
    # Plausible candidates carry all three shas
    for a in out:
        assert set(a["plausible_candidates"]) == {"a", "b", "c"}


# ---------------------------------------------------------------------------
# Path 4: organic (N/A, bucket C)
# ---------------------------------------------------------------------------

def test_organic_no_deploys():
    rc = [RC(RES, WS, cost_usd=30.0)]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    out = compute_attributions(rc, [], baselines)

    assert len(out) == 1
    a = out[0]
    assert a["method"] == "organic"
    assert a["confidence"] == "N/A"
    assert a["bucket"] == "C"
    assert a["commit_sha"] is None
    assert a["cost_delta_usd"] == 20.0


# ---------------------------------------------------------------------------
# Noise floor
# ---------------------------------------------------------------------------

def test_below_min_delta_skipped():
    # 10.4 vs 10 baseline → 0.4 delta, below MIN_DELTA_USD (1.0)
    rc = [RC(RES, WS, cost_usd=10.4)]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    out = compute_attributions(rc, [], baselines)
    assert out == []


# ---------------------------------------------------------------------------
# Priority: Path 2 (iac_create) takes precedence over Path 3 even when other
# deploys are in the window.
# ---------------------------------------------------------------------------

def test_iac_create_precedes_deploy_window():
    rc = [RC(RDS, WS, cost_usd=50.0)]
    deploys = [
        DeployRow(
            commit_sha="creator",
            deployed_at=WS - timedelta(hours=2),
            deployed_resources=[{"id": RDS, "type": "rds_instance", "region": "us-east-1", "account": "123"}],
            iac_changes=[{"action": "create", "resource_type": "aws_db_instance", "name": "x"}],
        ),
        DeployRow(
            commit_sha="also_in_window",
            deployed_at=WS - timedelta(minutes=30),
            deployed_resources=[{"id": RDS, "type": "rds_instance", "region": "us-east-1", "account": "123"}],
            iac_changes=[],
        ),
    ]
    out = compute_attributions(rc, deploys, {})
    assert len(out) == 1
    assert out[0]["method"] == "iac_create"
    assert out[0]["commit_sha"] == "creator"


# ---------------------------------------------------------------------------
# Idempotency: same inputs → identical output structurally (modulo uuid id)
# ---------------------------------------------------------------------------

def test_deterministic_output_shape():
    rc = [RC(RES, WS, cost_usd=18.0)]
    deploys = [
        DeployRow(
            commit_sha="code_sha",
            deployed_at=WS - timedelta(hours=1),
            deployed_resources=[{"id": RES, "type": "ecs_service", "region": "us-east-1", "account": "123"}],
            iac_changes=[],
        ),
    ]
    baselines = _baseline_from_flat(RES, hourly_cost=10.0)
    run1 = compute_attributions(rc, deploys, baselines)
    run2 = compute_attributions(rc, deploys, baselines)

    # IDs differ (uuids), everything else identical
    def _strip_ids(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [{k: v for k, v in r.items() if k != "id"} for r in rows]

    assert _strip_ids(run1) == _strip_ids(run2)
