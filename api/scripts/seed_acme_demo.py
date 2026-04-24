"""Seed script for the Acme demo narrative (Sprint 1 M3).

Populates the attribution tables with the 4 demo beats from sprint-1-demo.md §4 M3:

  1. Bad commit — RDS instance class change on day -3, +$420/mo, Bucket A / HIGH.
  2. Ambiguous hour — 3 commits co-deployed day -7, LOW / ambiguous.
  3. Organic window — 6-hour traffic spike day -5, no deploys, Bucket C.
  4. Normal baseline — small deltas to fill the rest.

-----------------------------------------------------------------------------
Idempotency & safety
-----------------------------------------------------------------------------
ALL seeded rows are scoped to one synthetic org (`org_acme_demo`) and one
synthetic AWS account id (`seed-acme-demo`). Wipe = delete where the scope
matches. Nothing outside that scope is touched.

Run with `--wipe-legacy` to additionally delete the MVP seed (acme/backend
fake data) — the `api/seed/seed.py` rows that were serving the
/dashboard on seed data before attribution shipped.

-----------------------------------------------------------------------------
Usage
-----------------------------------------------------------------------------
    cd api
    uv run python scripts/seed_acme_demo.py            # seed only
    uv run python scripts/seed_acme_demo.py --wipe-legacy   # + remove MVP seed
"""
from __future__ import annotations

import argparse
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

# Ensure `api/` is importable when run via `uv run python scripts/...`
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import get_db  # noqa: E402


# --- Scope markers (only rows matching these get wiped on re-run) ---------
SEED_ORG_ID = "org_acme_demo"
SEED_ACCOUNT_ID = "seed-acme-demo"
SEED_REGION = "us-east-1"

# Legacy MVP seed — what `api/seed/seed.py` wrote. We only delete this when
# --wipe-legacy is passed.
LEGACY_REPO = "acme/backend"
LEGACY_SERVICE_IDS = ["auth-service", "payment-api", "media-pipeline", "notification-svc"]

NOW = datetime(2026, 4, 24, 12, 0, 0, tzinfo=timezone.utc)  # match CLAUDE.md currentDate

# --- Services -------------------------------------------------------------
SERVICES = [
    {"id": "acme-api", "name": "Acme API", "team": "API"},
    {"id": "acme-worker", "name": "Acme Worker", "team": "Platform"},
    {"id": "acme-billing", "name": "Acme Billing", "team": "Payments"},
]

# --- Resources (one ARN per service) --------------------------------------
RESOURCE = {
    "acme-api": "arn:aws:ecs:us-east-1:seed:service/acme-api-prod",
    "acme-worker": "arn:aws:ecs:us-east-1:seed:service/acme-worker-prod",
    "acme-billing": "arn:aws:rds:us-east-1:seed:db:acme-billing-db",
}
RDS_RESOURCE = RESOURCE["acme-billing"]  # the "bad commit" upgrades this

AUTHORS = [
    ("alice", "alice@acme.io"),
    ("bob", "bob@acme.io"),
    ("carla", "carla@acme.io"),
    ("dev-bot", "bot@acme.io"),
]


# --- Narrative commits ---------------------------------------------------
def _commits() -> list[dict[str, Any]]:
    """~20 commits spanning 14 days. Explicit shas so beats are reproducible."""
    rows: list[dict[str, Any]] = []

    # Beat 1 — BAD COMMIT (day -3, RDS class change)
    rows.append({
        "sha": "bad1c0mm1t00000000000000000000000000000",
        "repo": "acme-labs/store",
        "branch": "main",
        "pr_number": 902,
        "author": "alice",
        "author_email": "alice@acme.io",
        "message": "infra(billing): upgrade RDS to db.r6g.xlarge for warehouse queries",
        "deployed_at": NOW - timedelta(days=3),
    })

    # Beat 2 — AMBIGUOUS HOUR (day -7, three commits co-deployed)
    amb_at = NOW - timedelta(days=7, hours=2)
    for i, (sha_stem, msg) in enumerate([
        ("amb1c0mm1t11111111111111111111111111111", "feat(worker): parallelize report generation"),
        ("amb2c0mm1t22222222222222222222222222222", "fix(api): tighten cache eviction window"),
        ("amb3c0mm1t33333333333333333333333333333", "chore(api): bump httpx to 0.27.2"),
    ]):
        rows.append({
            "sha": sha_stem,
            "repo": "acme-labs/store",
            "branch": "main",
            "pr_number": 870 + i,
            "author": AUTHORS[i % 3][0],
            "author_email": AUTHORS[i % 3][1],
            "message": msg,
            "deployed_at": amb_at,
        })

    # Beat 4 — baseline routine commits (~16) spread across 14 days
    routine = [
        ("fix(api): handle null user in audit log", -14, "bob"),
        ("chore(worker): upgrade celery to 5.4", -13, "carla"),
        ("feat(billing): paginated invoice list", -12, "alice"),
        ("docs: update onboarding README", -11, "dev-bot"),
        ("fix(api): idempotent webhook retry", -10, "bob"),
        ("feat(worker): retry exponential backoff", -9, "carla"),
        ("chore: bump fastapi to 0.115.4", -8, "dev-bot"),
        ("perf(api): index lookup on customer_id", -6, "alice"),
        ("fix(billing): 429 handling on Stripe API", -5, "carla"),
        ("refactor(worker): extract report module", -4, "bob"),
        ("feat(api): add /v2/search endpoint", -2, "alice"),
        ("fix(worker): race in job acknowledgment", -1, "carla"),
    ]
    for i, (msg, days_ago, author) in enumerate(routine):
        sha = f"base{i:04d}" + "0" * (40 - 4 - 4)
        rows.append({
            "sha": sha,
            "repo": "acme-labs/store",
            "branch": "main",
            "pr_number": 800 + i,
            "author": author,
            "author_email": f"{author}@acme.io",
            "message": msg,
            "deployed_at": NOW - timedelta(days=abs(days_ago), hours=(i * 3) % 23),
        })
    return rows


def _deploys(commits: list[dict]) -> list[dict]:
    out: list[dict] = []

    def mk(commit: dict, iac: list[dict] | None = None, resources: list[dict] | None = None):
        return {
            "id": str(uuid.uuid4()),
            "org_id": SEED_ORG_ID,
            "commit_sha": commit["sha"],
            "repo": commit["repo"],
            "branch": commit["branch"],
            "pr_number": commit.get("pr_number"),
            "deployed_at": commit["deployed_at"].isoformat().replace("+00:00", "Z"),
            "services_touched": _services_for_commit(commit),
            "iac_changes": iac or [],
            "deployed_resources": resources or [],
            "bucket_a_estimate_usd": sum((c.get("estimated_monthly_usd") or 0) for c in (iac or [])),
            "tags_applied": True,
        }

    # Bad commit — IaC modify on RDS
    bad = next(c for c in commits if c["sha"].startswith("bad1"))
    out.append(mk(
        bad,
        iac=[{
            "action": "modify",
            "resource_type": "aws_db_instance",
            "name": "acme-billing-db",
            "attribute": "instance_class",
            "from": "db.r6g.large",
            "to": "db.r6g.xlarge",
            "estimated_monthly_usd": 420.0,
        }],
        resources=[{"type": "rds_instance", "id": RDS_RESOURCE, "region": SEED_REGION, "account": SEED_ACCOUNT_ID}],
    ))

    # Ambiguous — 3 deploys same hour
    for c in commits:
        if c["sha"].startswith("amb"):
            out.append(mk(c))

    # Routine deploys (~8 of the 12 baseline)
    routine = [c for c in commits if c["sha"].startswith("base")][:8]
    for c in routine:
        out.append(mk(c))
    return out


def _services_for_commit(commit: dict) -> list[str]:
    msg = commit["message"].lower()
    svcs = []
    if "api" in msg or "webhook" in msg or "endpoint" in msg:
        svcs.append("acme-api")
    if "worker" in msg or "job" in msg or "celery" in msg or "report" in msg:
        svcs.append("acme-worker")
    if "billing" in msg or "invoice" in msg or "stripe" in msg or "rds" in msg:
        svcs.append("acme-billing")
    return svcs or ["acme-api"]


# --- Attribution beats ---------------------------------------------------
def _attributions(commits: list[dict]) -> list[dict]:
    """Pre-computed commit_attributions rows — M5 attribution engine not yet built."""
    rows: list[dict] = []

    def _attr(commit_sha: str | None, resource_id: str, hour: datetime,
              delta: float, method: str, confidence: str, bucket: str,
              candidates: list[str] | None = None) -> dict:
        return {
            "id": str(uuid.uuid4()),
            "org_id": SEED_ORG_ID,
            "commit_sha": commit_sha,
            "resource_id": resource_id,
            "hour": hour.isoformat().replace("+00:00", "Z"),
            "cost_delta_usd": delta,
            "method": method,
            "confidence": confidence,
            "bucket": bucket,
            "plausible_candidates": candidates or [],
        }

    # --- Beat 1: BAD COMMIT — IaC create/modify, +$420/mo → pro-rate per hour
    #  Upgrade persists; attribute $14/day for the 3 days since deploy.
    bad = next(c for c in commits if c["sha"].startswith("bad1"))
    for d in range(3):
        for h in [8, 14, 20]:  # three hours/day to make it visible, not overwhelming
            hour = (bad["deployed_at"] + timedelta(days=d, hours=h)).replace(minute=0, second=0, microsecond=0)
            rows.append(_attr(
                bad["sha"], RDS_RESOURCE, hour,
                delta=420.0 / 30 / 24 * 3,  # ~$1.75/hr × 9 hrs = ~$15.75 visible total
                method="iac_modify",
                confidence="HIGH", bucket="A",
            ))

    # --- Beat 2: AMBIGUOUS HOUR — 3 co-deployed commits, shared $18 delta
    ambs = [c for c in commits if c["sha"].startswith("amb")]
    amb_hour = ambs[0]["deployed_at"].replace(minute=0, second=0, microsecond=0)
    candidates = [c["sha"] for c in ambs]
    for c in ambs:
        rows.append(_attr(
            c["sha"], RESOURCE["acme-api"], amb_hour,
            delta=18.0 / len(ambs),
            method="deploy_window_multiple",
            confidence="LOW", bucket="ambiguous",
            candidates=candidates,
        ))

    # --- Beat 3: ORGANIC WINDOW — 6-hour spike on day -5, worker resource
    spike_start = (NOW - timedelta(days=5)).replace(hour=14, minute=0, second=0, microsecond=0)
    for h in range(6):
        hour = spike_start + timedelta(hours=h)
        rows.append(_attr(
            None, RESOURCE["acme-worker"], hour,
            delta=7.50,  # 6 × $7.50 = $45 total organic, pinned row
            method="organic",
            confidence="N/A", bucket="C",
        ))

    # --- Beat 4: BASELINE — small MEDIUM attributions for routine deploys
    routine = [c for c in commits if c["sha"].startswith("base")][:8]
    for c in routine:
        hour = c["deployed_at"].replace(minute=0, second=0, microsecond=0)
        svcs = _services_for_commit(c)
        resource = RESOURCE[svcs[0]]
        rows.append(_attr(
            c["sha"], resource, hour,
            delta=(hash(c["sha"]) % 80) + 5.0,  # $5-$85
            method="deploy_window_single",
            confidence="MEDIUM", bucket="B",
        ))
    return rows


# --- Resource costs (hourly, for /dashboard/spend totals) -----------------
def _resource_costs() -> list[dict]:
    """Sparse hourly rows for each resource across 14 days. Keeps totals
    realistic without blowing up Supabase. Not the attribution source of truth
    (those are commit_attributions) — just credible totals for the dashboard."""
    rows = []
    base_rates = {
        RESOURCE["acme-api"]: 0.82,       # ~$20/day
        RESOURCE["acme-worker"]: 0.55,    # ~$13/day
        RDS_RESOURCE: 1.20,               # ~$29/day pre-upgrade; +$14/day post
    }
    for days_ago in range(14, -1, -1):
        day_start = (NOW - timedelta(days=days_ago)).replace(hour=0, minute=0, second=0, microsecond=0)
        for h in range(0, 24, 2):  # every 2 hours, cuts volume 2x
            hour = day_start + timedelta(hours=h)
            for resource_id, rate in base_rates.items():
                cost = rate * 2  # 2-hour bucket
                # Bad-commit bump: RDS costs more after day -3
                if resource_id == RDS_RESOURCE and days_ago <= 3:
                    cost *= 1.48
                # Organic spike on day -5 in worker
                if resource_id == RESOURCE["acme-worker"] and days_ago == 5 and 14 <= h <= 20:
                    cost *= 3.0
                rows.append({
                    "account_id": SEED_ACCOUNT_ID,
                    "region": SEED_REGION,
                    "resource_id": resource_id,
                    "hour": hour.isoformat().replace("+00:00", "Z"),
                    "usage_type": "BoxUsage:seed",
                    "service_code": "AmazonRDS" if "rds" in resource_id else "AmazonECS",
                    "cost_usd": round(cost, 6),
                    "usage_qty": 2.0,
                    "commit_sha": None,
                    "service_tag": None,
                    "split_cost_usd": None,
                    "split_resource_id": None,
                    "created_at": NOW.isoformat().replace("+00:00", "Z"),
                })
    return rows


# --- Wipe + seed ---------------------------------------------------------
def _ensure_org(db) -> None:
    existing = db.table("organizations").select("id").eq("id", SEED_ORG_ID).execute().data
    if not existing:
        db.table("organizations").insert({"id": SEED_ORG_ID, "name": "Acme (Demo)"}).execute()


def _wipe_seeded(db) -> None:
    """Delete only rows scoped to our seed markers. Safe to run anytime."""
    # Order matters — FKs point at commits/services.
    db.table("commit_attributions").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("deploys").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("resource_costs").delete().eq("account_id", SEED_ACCOUNT_ID).execute()
    db.table("service_changes").delete().in_("service_id", [s["id"] for s in SERVICES]).execute()
    db.table("commits").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("services").delete().eq("org_id", SEED_ORG_ID).execute()


def _wipe_legacy(db) -> None:
    """Delete the MVP seed (acme/backend). User-authorized clean slate."""
    print("  → wiping legacy MVP seed (acme/backend)…")
    # Gather legacy commit shas first so we can clean every child row that
    # references them, regardless of which service_id the service_change used.
    legacy_commits = (
        db.table("commits").select("sha").eq("repo", LEGACY_REPO).execute().data
    )
    legacy_shas = [c["sha"] for c in legacy_commits]

    db.table("pr_estimates").delete().eq("repo", LEGACY_REPO).execute()
    if legacy_shas:
        # Chunk to stay under PostgREST URL-length limits on large lists.
        for i in range(0, len(legacy_shas), 100):
            db.table("service_changes").delete().in_("commit_sha", legacy_shas[i:i + 100]).execute()
    db.table("service_changes").delete().in_("service_id", LEGACY_SERVICE_IDS).execute()
    db.table("cost_records").delete().in_("service_id", LEGACY_SERVICE_IDS).execute()
    db.table("commits").delete().eq("repo", LEGACY_REPO).execute()
    db.table("services").delete().in_("id", LEGACY_SERVICE_IDS).execute()


def run(wipe_legacy: bool = False) -> None:
    db = get_db()

    print(f"Seed target: org={SEED_ORG_ID} aws_account={SEED_ACCOUNT_ID}")
    _ensure_org(db)

    if wipe_legacy:
        _wipe_legacy(db)

    print("  → wiping prior seed run…")
    _wipe_seeded(db)

    print("  → inserting services…")
    db.table("services").insert([
        {**s, "org_id": SEED_ORG_ID, "repo_paths": [], "aws_tags": []}
        for s in SERVICES
    ]).execute()

    commits = _commits()
    print(f"  → inserting {len(commits)} commits…")
    db.table("commits").insert([
        {
            "sha": c["sha"],
            "org_id": SEED_ORG_ID,
            "repo": c["repo"],
            "branch": c["branch"],
            "pr_number": c.get("pr_number"),
            "author": c["author"],
            "author_email": c["author_email"],
            "message": c["message"],
            "deployed_at": c["deployed_at"].isoformat().replace("+00:00", "Z"),
        }
        for c in commits
    ]).execute()

    deploys = _deploys(commits)
    print(f"  → inserting {len(deploys)} deploys…")
    db.table("deploys").insert(deploys).execute()

    rcs = _resource_costs()
    print(f"  → inserting {len(rcs)} resource_costs rows…")
    for i in range(0, len(rcs), 500):
        db.table("resource_costs").insert(rcs[i:i + 500]).execute()

    attrs = _attributions(commits)
    print(f"  → inserting {len(attrs)} commit_attributions rows…")
    db.table("commit_attributions").insert(attrs).execute()

    print("Done. Spot-check narrative:")
    print(f"  • bad-commit RDS delta  →  sha=bad1… method=iac_modify HIGH bucket=A")
    print(f"  • ambiguous hour        →  3 commits, method=deploy_window_multiple LOW bucket=ambiguous")
    print(f"  • organic spike (day-5) →  method=organic N/A bucket=C")
    print(f"  • baseline              →  ~8 deploys, method=deploy_window_single MEDIUM bucket=B")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--wipe-legacy", action="store_true",
                    help="Also delete the MVP seed (acme/backend). One-time clean-slate operation.")
    args = ap.parse_args()
    run(wipe_legacy=args.wipe_legacy)
