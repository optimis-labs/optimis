"""Attribution engine — Sprint 1 happy-path implementation.

Pseudocode source: docs/plans/attribution-engine.md §4.4.

The module exposes two layers:

    compute_attributions(rc_rows, deploys, baselines) -> list[dict]
        Pure function, easy to fixture-test. No DB.

    attribute_window(account_id, window_start, window_end, db=None) -> int
        Thin shell that loads the inputs from Supabase, delegates to the pure
        function, and upserts results. Called after CUR ingestion (M4) and at
        the tail of the seeder (optional).

Notes on deviations from §4.4 (all allowed by sprint-1-demo.md §5 M5):
- Edge handling (resource decommission, autoscaling mitigation) skipped.
- Baseline: 14-day median at same hour-of-week; if <14d history available,
  falls back to the median of all rows in the 14d window.
- `bucket` values: plan §4.5 canon wins over §4.4 pseudocode ("organic" →
  "C"). Documented at the top of CLAUDE.md note.
"""
from __future__ import annotations

import statistics
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from supabase import Client


MIN_DELTA_USD = 0.0          # noise floor disabled — small accounts need every row
SPLIT_PATH_WINDOW = timedelta(hours=0)   # Path 1 works row-by-row
IAC_LOOKBACK = timedelta(hours=24)
DEPLOY_LOOKBACK = timedelta(hours=3)
BASELINE_DAYS = 14


# ---------------------------------------------------------------------------
# Pure types
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class RC:
    """Minimal projection of a resource_costs row the engine cares about."""
    resource_id: str
    hour: datetime
    cost_usd: float
    commit_sha: str | None = None
    split_cost_usd: float | None = None


@dataclass(frozen=True)
class DeployRow:
    commit_sha: str
    deployed_at: datetime
    deployed_resources: list[dict]      # [{type, id, region, account}]
    iac_changes: list[dict]             # raw iac_changes from /ingest/deploy


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------

def _hour_of_week(dt: datetime) -> tuple[int, int]:
    return (dt.weekday(), dt.hour)


def build_baselines(history: list[RC]) -> dict[tuple[str, int, int], float]:
    """Group historical resource_costs by (resource_id, dow, hour-of-day) and
    take the median. Caller supplies ≤14 days of prior cost rows."""
    buckets: dict[tuple[str, int, int], list[float]] = {}
    for r in history:
        dow, hod = _hour_of_week(r.hour)
        buckets.setdefault((r.resource_id, dow, hod), []).append(r.cost_usd)
    return {k: statistics.median(v) for k, v in buckets.items()}


def _deploys_touching(resource_id: str, deploys: list[DeployRow],
                       start: datetime, end: datetime) -> list[DeployRow]:
    out = []
    for d in deploys:
        if not (start <= d.deployed_at < end):
            continue
        if any(r.get("id") == resource_id for r in d.deployed_resources):
            out.append(d)
    return out


def _resource_creators(resource_id: str, deploys: list[DeployRow],
                        start: datetime, end: datetime) -> list[DeployRow]:
    out = []
    for d in _deploys_touching(resource_id, deploys, start, end):
        actions = {c.get("action") for c in d.iac_changes}
        if "create" in actions:
            out.append(d)
    return out


def _new_attr(**kwargs) -> dict[str, Any]:
    row = {
        "id": str(uuid.uuid4()),
        "plausible_candidates": [],
        **kwargs,
    }
    return row


# ---------------------------------------------------------------------------
# Pure core
# ---------------------------------------------------------------------------

def compute_attributions(
    rc_rows: list[RC],
    deploys: list[DeployRow],
    baselines: dict[tuple[str, int, int], float],
    *,
    org_id: str | None = None,
) -> list[dict[str, Any]]:
    """Produce attribution rows for each (resource_id, hour) in the input.

    rc_rows must be the window being attributed (not the history — that's
    already folded into `baselines`). `deploys` should include anything within
    IAC_LOOKBACK before window_start so early-window hours see them.
    """
    # Group by (resource_id, hour)
    groups: dict[tuple[str, datetime], list[RC]] = {}
    for r in rc_rows:
        groups.setdefault((r.resource_id, r.hour), []).append(r)

    # Earliest hour each resource appears in this attribution window. Used
    # below to defend against false-positive iac_create claims when a resource
    # was visible before the deploy that supposedly created it.
    first_seen_in_window: dict[str, datetime] = {}
    for r in rc_rows:
        cur = first_seen_in_window.get(r.resource_id)
        if cur is None or r.hour < cur:
            first_seen_in_window[r.resource_id] = r.hour

    out: list[dict[str, Any]] = []
    for (resource_id, hour), rows in sorted(groups.items()):
        total_cost = sum(r.cost_usd for r in rows)
        dow, hod = _hour_of_week(hour)
        prior = baselines.get((resource_id, dow, hod))
        # Pre-compute the resource's history pool — used both for fallback
        # baseline AND for distinguishing genuinely-new resources from
        # pre-existing ones. A resource with ANY history isn't a creation.
        fallback_pool = [v for (rid, _, _), v in baselines.items() if rid == resource_id]
        has_history = bool(fallback_pool)
        if prior is None:
            # <14d history — fall back to overall median for this resource
            prior = statistics.median(fallback_pool) if fallback_pool else 0.0
        delta = total_cost - prior

        if abs(delta) < MIN_DELTA_USD:
            continue

        # --- Path 1: Split Cost Allocation Data with commit SHA tag ---------
        tagged = [r for r in rows if r.commit_sha and r.split_cost_usd is not None]
        if tagged:
            # Proportional baseline share: split prior evenly across rows
            per_row_baseline = prior / len(rows) if rows else 0.0
            for r in tagged:
                delta_r = (r.split_cost_usd or 0.0) - per_row_baseline
                if abs(delta_r) < MIN_DELTA_USD:
                    continue
                out.append(_new_attr(
                    org_id=org_id,
                    commit_sha=r.commit_sha,
                    resource_id=resource_id,
                    hour=hour,
                    cost_delta_usd=round(delta_r, 6),
                    method="split_cost_allocation",
                    confidence="HIGH",
                    bucket="B",
                ))
            continue

        # --- Path 2: Bucket A — iac_create on resource newly appearing -----
        # ONLY claim iac_create when the resource is genuinely new. A resource
        # is genuinely new iff it has no billing history (baseline pool empty)
        # AND no rows in the attribution window prior to the deploy that
        # supposedly created it. A resource that appeared in CUR before the
        # deploy was modified, not created.
        if not has_history:
            iac_lookback_start = hour - IAC_LOOKBACK
            creators = _resource_creators(resource_id, deploys, iac_lookback_start, hour + timedelta(seconds=1))
            if creators:
                creator = min(creators, key=lambda d: d.deployed_at)
                first_seen = first_seen_in_window.get(resource_id)
                pre_existed = first_seen is not None and first_seen < creator.deployed_at
                if not pre_existed:
                    # Genuinely new resource — attribute total to earliest creator
                    out.append(_new_attr(
                        org_id=org_id,
                        commit_sha=creator.commit_sha,
                        resource_id=resource_id,
                        hour=hour,
                        cost_delta_usd=round(total_cost, 6),
                        method="iac_create",
                        confidence="HIGH",
                        bucket="A",
                    ))
                    continue

        # --- Path 3: Bucket B — deploys to existing resource ---------------
        deploy_lookback_start = hour - DEPLOY_LOOKBACK
        in_window = _deploys_touching(resource_id, deploys, deploy_lookback_start, hour + timedelta(seconds=1))

        if len(in_window) == 0:
            out.append(_new_attr(
                org_id=org_id,
                commit_sha=None,
                resource_id=resource_id,
                hour=hour,
                cost_delta_usd=round(delta, 6),
                method="organic",
                confidence="N/A",
                bucket="C",
            ))
        elif len(in_window) == 1:
            out.append(_new_attr(
                org_id=org_id,
                commit_sha=in_window[0].commit_sha,
                resource_id=resource_id,
                hour=hour,
                cost_delta_usd=round(delta, 6),
                method="deploy_window_single",
                confidence="MEDIUM",
                bucket="B",
            ))
        else:
            candidates = [d.commit_sha for d in in_window]
            share = round(delta / len(in_window), 6)
            for d in in_window:
                out.append(_new_attr(
                    org_id=org_id,
                    commit_sha=d.commit_sha,
                    resource_id=resource_id,
                    hour=hour,
                    cost_delta_usd=share,
                    method="deploy_window_multiple",
                    confidence="LOW",
                    bucket="ambiguous",
                    plausible_candidates=candidates,
                ))

    return out


# ---------------------------------------------------------------------------
# DB shell
# ---------------------------------------------------------------------------

def _iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def _parse(dt: str | datetime) -> datetime:
    if isinstance(dt, datetime):
        return dt
    # Supabase returns ISO strings; handle trailing Z.
    return datetime.fromisoformat(dt.replace("Z", "+00:00"))


def _fetch_rc(db: Client, account_id: str, start: datetime, end: datetime) -> list[RC]:
    res = (
        db.table("resource_costs")
        .select("resource_id,hour,cost_usd,commit_sha,split_cost_usd")
        .eq("account_id", account_id)
        .gte("hour", _iso(start))
        .lt("hour", _iso(end))
        .execute()
    )
    return [
        RC(
            resource_id=r["resource_id"],
            hour=_parse(r["hour"]),
            cost_usd=float(r["cost_usd"]),
            commit_sha=r.get("commit_sha"),
            split_cost_usd=float(r["split_cost_usd"]) if r.get("split_cost_usd") is not None else None,
        )
        for r in (res.data or [])
    ]


def _fetch_deploys(db: Client, start: datetime, end: datetime) -> list[DeployRow]:
    res = (
        db.table("deploys")
        .select("commit_sha,deployed_at,deployed_resources,iac_changes")
        .gte("deployed_at", _iso(start - IAC_LOOKBACK))
        .lt("deployed_at", _iso(end))
        .execute()
    )
    out = []
    for r in (res.data or []):
        out.append(DeployRow(
            commit_sha=r["commit_sha"],
            deployed_at=_parse(r["deployed_at"]),
            deployed_resources=r.get("deployed_resources") or [],
            iac_changes=r.get("iac_changes") or [],
        ))
    return out


def attribute_window(
    account_id: str,
    window_start: datetime,
    window_end: datetime,
    db: Client | None = None,
    org_id: str | None = None,
) -> int:
    """Re-attribute every (resource, hour) in [window_start, window_end).

    Returns the number of attribution rows written. Idempotent: deletes
    prior rows for the covered (resource_id, hour) pairs before inserting.
    """
    if db is None:
        from app.database import get_db
        db = get_db()

    rc_rows = _fetch_rc(db, account_id, window_start, window_end)
    history_start = window_start - timedelta(days=BASELINE_DAYS)
    history_rows = _fetch_rc(db, account_id, history_start, window_start)
    baselines = build_baselines(history_rows)
    deploys = _fetch_deploys(db, window_start, window_end)

    attrs = compute_attributions(rc_rows, deploys, baselines, org_id=org_id)

    if not attrs:
        return 0

    # Idempotency: delete existing rows for each (resource_id, hour) we're
    # about to write. Cheaper per-hour than a full wipe.
    pairs = sorted({(a["resource_id"], a["hour"]) for a in attrs})
    for rid, hour in pairs:
        db.table("commit_attributions").delete().eq("resource_id", rid).eq("hour", _iso(hour)).execute()

    # Serialize datetimes for JSON transport
    payload = [{**a, "hour": _iso(a["hour"])} for a in attrs]
    for i in range(0, len(payload), 500):
        db.table("commit_attributions").insert(payload[i:i + 500]).execute()

    return len(attrs)
