"""Attribution + spend-summary read endpoints (M6).

- GET /v1/spend-summary?range=7d|30d      — hero number + organic breakdown
- GET /v1/attributions?from=&to=&min_confidence=&service=
                                          — ranked commit rows for /dashboard/spend
- GET /v1/attributions/{commit_sha}        — detail for /dashboard/commits/[sha]

Scope: auth'd user's org, strictly. Users see ONLY their own org's data.
New sign-ups get a clean, empty dashboard until their AWS account is
connected.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from supabase import Client

from app.auth import get_current_org
from app.database import get_db


router = APIRouter(tags=["attributions"])

CONFIDENCE_RANK = {"HIGH": 3, "MEDIUM": 2, "LOW": 1, "N/A": 0}


# ---------------------------------------------------------------------------
# Response models
# ---------------------------------------------------------------------------

class AttributionRow(BaseModel):
    id: str
    commit_sha: str | None
    resource_id: str
    hour: datetime
    cost_delta_usd: float
    method: str
    confidence: str
    bucket: str
    plausible_candidates: list[str]
    # commit metadata (joined)
    author: str | None = None
    author_email: str | None = None
    message: str | None = None
    pr_number: int | None = None
    repo: str | None = None
    # service tag (joined from resource_costs by resource_id)
    service_tag: str | None = None
    service_code: str | None = None


class SpendSummary(BaseModel):
    range: str
    org_id: str
    total_usd: float
    prev_total_usd: float
    delta_usd: float
    pct_change: float
    organic_usd: float
    top_commits: list[AttributionRow]
    bucket_breakdown: dict[str, float]


class CommitAttributionDetail(BaseModel):
    commit_sha: str
    author: str | None
    author_email: str | None
    message: str | None
    pr_number: int | None
    repo: str | None
    deployed_at: datetime | None
    total_delta_usd: float
    methods: list[str]
    confidence: str
    bucket: str
    plausible_candidates: list[str]
    attributions: list[AttributionRow]
    timeline: list[dict[str, Any]]  # [{hour, cost_usd}]
    # Per-resource lifecycle metadata (CUR-derived):
    #   resource_id → {last_billed_hour, billing_active}
    resource_lifecycle: dict[str, dict[str, Any]] = {}
    # Resources that were explicitly destroyed during this commit's deploys
    # (from CFN DELETE_COMPLETE events in iac_changes).
    destroyed_resources: list[str] = []


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _window_for_range(range_: str) -> tuple[datetime, datetime, datetime]:
    """Return (window_start, window_end, prev_window_start)."""
    if range_ == "all":
        days = 3650  # 10 years, effectively "all"
    elif range_.endswith("d") and range_[:-1].isdigit():
        days = int(range_[:-1])
    else:
        days = 30
    now = datetime.now(tz=timezone.utc)
    window_end = now
    window_start = now - timedelta(days=days)
    prev_start = window_start - timedelta(days=days)
    return window_start, window_end, prev_start


def _hydrate_commit_fields(db: Client, attrs: list[dict], org_id: str) -> list[dict]:
    """Attach author/message/pr_number/repo to each attribution row."""
    shas = sorted({a["commit_sha"] for a in attrs if a.get("commit_sha")})
    if not shas:
        return attrs
    # Chunk to keep the URL short
    by_sha: dict[str, dict] = {}
    for i in range(0, len(shas), 100):
        chunk = shas[i:i + 100]
        rows = (
            db.table("commits")
            .select("sha,author,author_email,message,pr_number,repo,deployed_at")
            .in_("sha", chunk)
            .execute()
            .data
            or []
        )
        for r in rows:
            by_sha[r["sha"]] = r
    for a in attrs:
        meta = by_sha.get(a.get("commit_sha") or "")
        if meta:
            a["author"] = meta.get("author")
            a["author_email"] = meta.get("author_email")
            a["message"] = meta.get("message")
            a["pr_number"] = meta.get("pr_number")
            a["repo"] = meta.get("repo")
    return attrs


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.get("/attributions", response_model=list[AttributionRow])
def list_attributions(
    from_date: datetime | None = Query(None, alias="from"),
    to_date: datetime | None = Query(None, alias="to"),
    min_confidence: str | None = Query(None, pattern="^(LOW|MEDIUM|HIGH|N/A)$"),
    service: str | None = Query(None),
    limit: int = Query(200, ge=1, le=1000),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    q = db.table("commit_attributions").select(
        "id,commit_sha,resource_id,hour,cost_delta_usd,method,confidence,bucket,plausible_candidates"
    ).eq("org_id", org_id)
    if from_date:
        q = q.gte("hour", from_date.isoformat())
    if to_date:
        q = q.lt("hour", to_date.isoformat())
    rows = q.execute().data or []

    if min_confidence:
        threshold = CONFIDENCE_RANK[min_confidence]
        rows = [r for r in rows if CONFIDENCE_RANK.get(r["confidence"], 0) >= threshold]

    # Rank: largest absolute delta first, then most recent
    rows.sort(key=lambda r: (abs(float(r["cost_delta_usd"])), r["hour"]), reverse=True)
    rows = rows[:limit]

    rows = _hydrate_commit_fields(db, rows, org_id)
    return rows


@router.get("/spend-summary", response_model=SpendSummary)
def spend_summary(
    range: str = Query("30d", pattern="^(\\d+d|all)$"),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    w_start, w_end, prev_start = _window_for_range(range)

    curr = (
        db.table("commit_attributions")
        .select("commit_sha,cost_delta_usd,method,bucket,hour,resource_id,confidence,plausible_candidates,id")
        .eq("org_id", org_id)
        .gte("hour", w_start.isoformat())
        .lt("hour", w_end.isoformat())
        .execute()
        .data
        or []
    )
    prev = (
        db.table("commit_attributions")
        .select("cost_delta_usd")
        .eq("org_id", org_id)
        .gte("hour", prev_start.isoformat())
        .lt("hour", w_start.isoformat())
        .execute()
        .data
        or []
    )

    total = sum(float(r["cost_delta_usd"]) for r in curr)
    prev_total = sum(float(r["cost_delta_usd"]) for r in prev)
    delta = total - prev_total
    pct = (delta / prev_total * 100.0) if prev_total else 0.0
    organic = sum(float(r["cost_delta_usd"]) for r in curr if r["bucket"] == "C")

    bucket_break: dict[str, float] = {"A": 0.0, "B": 0.0, "C": 0.0, "ambiguous": 0.0}
    for r in curr:
        bucket_break[r["bucket"]] = bucket_break.get(r["bucket"], 0.0) + float(r["cost_delta_usd"])

    top = sorted(curr, key=lambda r: abs(float(r["cost_delta_usd"])), reverse=True)[:10]
    top = _hydrate_commit_fields(db, top, org_id)

    return SpendSummary(
        range=range,
        org_id=org_id,
        total_usd=round(total, 2),
        prev_total_usd=round(prev_total, 2),
        delta_usd=round(delta, 2),
        pct_change=round(pct, 2),
        organic_usd=round(organic, 2),
        top_commits=top,
        bucket_breakdown={k: round(v, 2) for k, v in bucket_break.items()},
    )


class PRImpact(BaseModel):
    pr_number: int
    repo: str | None
    title: str | None
    total_delta_usd: float
    n_commits: int
    confidence: str
    bucket: str
    earliest_hour: datetime | None
    commit_shas: list[str]
    authors: list[str]


@router.get("/prs", response_model=list[PRImpact])
def list_prs(
    range: str = Query("30d", pattern="^(\\d+d|all)$"),
    repo: str | None = Query(None),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    """Aggregate commit_attributions by pr_number. Useful for teams that want
    a per-PR cost-impact view rather than per-commit."""
    w_start, w_end, _ = _window_for_range(range)
    q = (
        db.table("commit_attributions")
        .select("commit_sha,cost_delta_usd,confidence,bucket,hour")
        .eq("org_id", org_id)
        .gte("hour", w_start.isoformat())
        .lt("hour", w_end.isoformat())
    )
    rows = q.execute().data or []
    if not rows:
        return []

    shas = sorted({r["commit_sha"] for r in rows if r.get("commit_sha")})
    commit_meta: dict[str, dict] = {}
    for i in range(0, len(shas), 100):
        chunk = shas[i:i + 100]
        cm = (
            db.table("commits")
            .select("sha,author,message,pr_number,repo")
            .in_("sha", chunk)
            .execute()
            .data or []
        )
        for c in cm:
            commit_meta[c["sha"]] = c

    pr_groups: dict[tuple[int, str | None], dict] = {}
    for r in rows:
        sha = r.get("commit_sha")
        if not sha:
            continue
        meta = commit_meta.get(sha) or {}
        pr_num = meta.get("pr_number")
        if pr_num is None:
            continue
        if repo and meta.get("repo") != repo:
            continue
        key = (pr_num, meta.get("repo"))
        g = pr_groups.setdefault(key, {
            "pr_number": pr_num,
            "repo": meta.get("repo"),
            "title": (meta.get("message") or "").splitlines()[0] if meta.get("message") else None,
            "total_delta_usd": 0.0,
            "n_commits": 0,
            "confidence": "N/A",
            "bucket": "C",
            "earliest_hour": None,
            "commit_shas": set(),
            "authors": set(),
        })
        g["total_delta_usd"] += float(r["cost_delta_usd"])
        g["commit_shas"].add(sha)
        if meta.get("author"):
            g["authors"].add(meta["author"])
        if CONFIDENCE_RANK.get(r["confidence"], 0) > CONFIDENCE_RANK.get(g["confidence"], 0):
            g["confidence"] = r["confidence"]
        if r["bucket"] == "A":
            g["bucket"] = "A"
        elif r["bucket"] == "B" and g["bucket"] not in ("A",):
            g["bucket"] = "B"
        h = datetime.fromisoformat(r["hour"].replace("Z", "+00:00")) if isinstance(r["hour"], str) else r["hour"]
        if g["earliest_hour"] is None or h < g["earliest_hour"]:
            g["earliest_hour"] = h

    out = []
    for g in pr_groups.values():
        out.append(PRImpact(
            pr_number=g["pr_number"],
            repo=g["repo"],
            title=g["title"],
            total_delta_usd=round(g["total_delta_usd"], 6),
            n_commits=len(g["commit_shas"]),
            confidence=g["confidence"],
            bucket=g["bucket"],
            earliest_hour=g["earliest_hour"],
            commit_shas=sorted(g["commit_shas"]),
            authors=sorted(g["authors"]),
        ))
    out.sort(key=lambda p: abs(p.total_delta_usd), reverse=True)
    return out


@router.get("/attributions/{commit_sha}", response_model=CommitAttributionDetail)
def attribution_detail(
    commit_sha: str,
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    commit = (
        db.table("commits")
        .select("sha,author,author_email,message,pr_number,repo,deployed_at")
        .eq("sha", commit_sha)
        .limit(1)
        .execute()
        .data
    )
    if not commit:
        raise HTTPException(404, f"Commit {commit_sha} not found")
    c = commit[0]

    attrs = (
        db.table("commit_attributions")
        .select("id,commit_sha,resource_id,hour,cost_delta_usd,method,confidence,bucket,plausible_candidates")
        .eq("org_id", org_id)
        .eq("commit_sha", commit_sha)
        .execute()
        .data
        or []
    )
    if not attrs:
        raise HTTPException(404, f"No attributions for {commit_sha} in org {org_id}")

    attrs.sort(key=lambda r: r["hour"])

    # Hydrate service_tag + service_code from resource_costs for each unique
    # resource_id so the dashboard can group attribution rows by service.
    unique_rids = sorted({r["resource_id"] for r in attrs})
    rid_to_meta: dict[str, dict] = {}
    for i in range(0, len(unique_rids), 50):
        chunk = unique_rids[i:i + 50]
        rc = (
            db.table("resource_costs")
            .select("resource_id,service_tag,service_code")
            .in_("resource_id", chunk)
            .execute()
            .data
            or []
        )
        for row in rc:
            rid = row["resource_id"]
            existing = rid_to_meta.get(rid)
            if existing is None or (existing.get("service_tag") is None and row.get("service_tag")):
                rid_to_meta[rid] = {"service_tag": row.get("service_tag"), "service_code": row.get("service_code")}
    for r in attrs:
        meta = rid_to_meta.get(r["resource_id"], {})
        r["service_tag"] = meta.get("service_tag")
        r["service_code"] = meta.get("service_code")

    total = round(sum(float(r["cost_delta_usd"]) for r in attrs), 6)
    methods = sorted({r["method"] for r in attrs})
    # Worst (lowest) confidence reflects honestly how certain the whole attribution is
    conf = min((r["confidence"] for r in attrs), key=lambda x: CONFIDENCE_RANK.get(x, 0))
    bucket = attrs[0]["bucket"]  # all bucketed the same for a given commit in practice
    candidates = sorted({sha for r in attrs for sha in (r.get("plausible_candidates") or [])})

    # Timeline: resource_costs for the resources this commit touched,
    # anchored on the earliest *attributed* hour rather than commit.deployed_at.
    # This handles backfilled deploys where the commit's git timestamp differs
    # from when the resources actually first billed.
    resource_ids = sorted({r["resource_id"] for r in attrs})
    timeline = []
    if resource_ids and attrs:
        # attrs is sorted by hour above
        earliest_attr_hour = attrs[0]["hour"]
        if isinstance(earliest_attr_hour, str):
            earliest_attr_hour = datetime.fromisoformat(earliest_attr_hour.replace("Z", "+00:00"))
        anchor = earliest_attr_hour
        start = anchor - timedelta(hours=24)
        end = anchor + timedelta(hours=48)
        for rid in resource_ids:
            rc_rows = (
                db.table("resource_costs")
                .select("hour,cost_usd")
                .eq("resource_id", rid)
                .gte("hour", start.isoformat())
                .lt("hour", end.isoformat())
                .execute()
                .data
                or []
            )
            for rc in rc_rows:
                timeline.append({"resource_id": rid, "hour": rc["hour"], "cost_usd": float(rc["cost_usd"])})
    timeline.sort(key=lambda x: x["hour"])

    # Lifecycle: for each touched resource_id, find the latest billed hour.
    # If it's > 24h old, flag as destroyed.
    now = datetime.now(tz=timezone.utc)
    lifecycle: dict[str, dict] = {}
    for i in range(0, len(resource_ids), 50):
        chunk = resource_ids[i:i + 50]
        rows = (
            db.table("resource_costs")
            .select("resource_id,hour")
            .in_("resource_id", chunk)
            .order("hour", desc=True)
            .execute()
            .data or []
        )
        # Group by resource_id, take max hour
        for r in rows:
            rid = r["resource_id"]
            h = datetime.fromisoformat(r["hour"].replace("Z", "+00:00")) if isinstance(r["hour"], str) else r["hour"]
            if rid not in lifecycle or h > lifecycle[rid]["last_billed_hour"]:
                lifecycle[rid] = {"last_billed_hour": h}
    for rid, meta in lifecycle.items():
        gap_hours = (now - meta["last_billed_hour"]).total_seconds() / 3600
        meta["last_billed_hour"] = meta["last_billed_hour"].isoformat()
        meta["billing_active"] = gap_hours < 24
        meta["gap_hours"] = round(gap_hours, 1)

    # Lineage: for each resource_id, look up the commit that introduced its IaC
    # design. Customer-side this would be computed in record_deploy.py via
    # `git blame`; here we read from the resource_lineage table which we
    # back-populate with the same data.
    if resource_ids:
        for i in range(0, len(resource_ids), 100):
            chunk = resource_ids[i:i + 100]
            lin_rows = (
                db.table("resource_lineage")
                .select("resource_id,introduced_by_commit_sha,introduced_commit_message,"
                        "last_modified_by_commit_sha,last_modified_commit_message,"
                        "file_path,line,construct_id")
                .in_("resource_id", chunk)
                .execute()
                .data or []
            )
            for ln in lin_rows:
                meta = lifecycle.setdefault(ln["resource_id"], {})
                meta["lineage"] = {
                    "introduced_by_commit_sha": ln.get("introduced_by_commit_sha"),
                    "introduced_commit_message": ln.get("introduced_commit_message"),
                    "last_modified_by_commit_sha": ln.get("last_modified_by_commit_sha"),
                    "last_modified_commit_message": ln.get("last_modified_commit_message"),
                    "file_path": ln.get("file_path"),
                    "line": ln.get("line"),
                    "construct_id": ln.get("construct_id"),
                }

    # Destroyed resources from this commit's deploy manifests' iac_changes.
    deploys_for_commit = (
        db.table("deploys")
        .select("iac_changes,deployed_resources")
        .eq("commit_sha", commit_sha)
        .eq("org_id", org_id)
        .execute()
        .data or []
    )
    destroyed: set[str] = set()
    for d in deploys_for_commit:
        changes = d.get("iac_changes") or []
        deployed = {r.get("id") for r in (d.get("deployed_resources") or []) if r.get("id")}
        for ch in changes:
            if ch.get("action") == "delete":
                # iac_changes uses logical names; cross-reference to deployed_resources for ARNs
                name = ch.get("name")
                # If we can find an ARN containing the logical name, that's our id; else use name.
                match = next((rid for rid in deployed if name and name in rid), None)
                destroyed.add(match or name)

    return CommitAttributionDetail(
        commit_sha=commit_sha,
        author=c.get("author"),
        author_email=c.get("author_email"),
        message=c.get("message"),
        pr_number=c.get("pr_number"),
        repo=c.get("repo"),
        deployed_at=c.get("deployed_at"),
        total_delta_usd=total,
        methods=methods,
        confidence=conf,
        bucket=bucket,
        plausible_candidates=candidates,
        attributions=attrs,
        timeline=timeline,
        resource_lifecycle=lifecycle,
        destroyed_resources=sorted(destroyed),
    )
