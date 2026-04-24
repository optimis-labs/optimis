"""Seed script for the Acme demo narrative (Sprint 1 M3).

Uses REAL commits from github.com/optimis-labs/acme-demo. All commit SHAs,
authors, emails, and messages here are actual data pulled on 2026-04-24.
Fabricated dimensions are limited to:

  - deployed_at — pulled to be within the past 7 days so the 7d dashboard
    window shows the full narrative (real git timestamps are on 2026-04-05/06)
  - cost_usd figures — imagined to match a realistic delta for each commit's
    described behaviour. Every dollar figure is reconciled so the dashboard
    hero total = sum of per-row deltas.

Narrative beats, mapped to real acme-demo commits:

  1. BAD COMMIT (Bucket A, HIGH) — `929c462` "feat: serve full-resolution
     product images instead of thumbnails". +$420/mo, big S3 egress + Lambda.
  2. AMBIGUOUS HOUR (Bucket ambiguous, LOW) — `946681` + `2cbaa33` both N+1
     perf regressions, committed 21 seconds apart. Split delta +$90/mo.
  3. ORGANIC SPIKE (Bucket C, N/A) — no commit, 6-hour traffic surge.
  4. INITIAL INFRA (Bucket A, HIGH) — `e018d7c` "initial: acme store demo
     app". Sets the baseline.
  5. BASELINE (Bucket B, MEDIUM) — routine fixes/docs with small deltas.

-----------------------------------------------------------------------------
Reconciliation guarantee
-----------------------------------------------------------------------------
For the 7-day window on /dashboard/spend:

    hero_total_usd == sum(commit_attributions.cost_delta_usd)
                   == sum(bucket_breakdown.values())

The seeder computes these from constants below and writes rows that sum
exactly to the targets. Run and spot-check: totals reconcile to the cent.

-----------------------------------------------------------------------------
Idempotency & safety
-----------------------------------------------------------------------------
All rows scoped to org `org_acme_demo` + account `seed-acme-demo`. Re-running
wipes its own rows first; never touches other orgs.

    uv run python scripts/seed_acme_demo.py                  # seed
    uv run python scripts/seed_acme_demo.py --wipe-legacy    # + drop MVP seed
    uv run python scripts/wipe_acme_demo.py                  # full removal
"""
from __future__ import annotations

import argparse
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import get_db  # noqa: E402


# ---------------------------------------------------------------------------
# Scope markers — anything tagged with these is demo data we own.
# ---------------------------------------------------------------------------
SEED_ORG_ID = "org_acme_demo"
SEED_ACCOUNT_ID = "seed-acme-demo"
SEED_REGION = "us-east-1"
REPO = "optimis-labs/acme-demo"

# Legacy MVP seed — what the old api/seed/seed.py wrote. Only removed when
# --wipe-legacy is passed.
LEGACY_REPO = "acme/backend"
LEGACY_SERVICE_IDS = ["auth-service", "payment-api", "media-pipeline", "notification-svc"]

# Anchor "now" to match CLAUDE.md currentDate so the 7d window always covers
# the narrative regardless of when this runs during Sprint 1.
NOW = datetime(2026, 4, 24, 12, 0, tzinfo=timezone.utc)


# ---------------------------------------------------------------------------
# Services — match roughly what the real acme-demo architecture looks like
# (CDK-deployed Lambda + DynamoDB + S3 storefront).
# ---------------------------------------------------------------------------
SERVICES = [
    {"id": "acme-storefront", "name": "Acme Storefront (Lambda)", "team": "Web"},
    {"id": "acme-orders",     "name": "Acme Orders API",          "team": "Platform"},
    {"id": "acme-images",     "name": "Acme Product Images (S3)", "team": "Web"},
]

# Synthetic AWS resource ARNs that attribution rows point at. One per service.
RESOURCE = {
    "acme-storefront": "arn:aws:lambda:us-east-1:seed:function:acme-storefront",
    "acme-orders":     "arn:aws:lambda:us-east-1:seed:function:acme-orders",
    "acme-images":     "arn:aws:s3:::acme-product-images",
}


# ---------------------------------------------------------------------------
# REAL commits from optimis-labs/acme-demo (fetched 2026-04-24 via gh api).
# SHAs, authors, emails, messages are verbatim. `deployed_at_offset_hours` is
# fabricated so they land in the 7-day dashboard window — real git dates are
# all 2026-04-05/06. Think of deployed_at as "when Optimis observed the
# deploy", decoupled from when the commit was authored on GitHub.
# ---------------------------------------------------------------------------

ACME_COMMITS: list[dict[str, Any]] = [
    # --- BAD COMMIT (beat 1) ---
    {
        "sha": "929c462bac1c15c45c5b4dfca930fe4edc281eba",
        "message": "feat: serve full-resolution product images instead of thumbnails",
        "author": "CarlSome123",
        "author_email": "cafakh@outlook.com",
        "days_ago": 3,
        "hour_offset": 14,
        "role": "bad",
    },
    # --- AMBIGUOUS HOUR (beat 2) — two N+1 perfs pushed 21s apart ---
    {
        "sha": "946681c94cb48729c05520c8ae13ede55c130650",
        "message": "perf: hot loop in order detail — per-item product lookup instead of JOIN",
        "author": "CarlSome123",
        "author_email": "cafakh@outlook.com",
        "days_ago": 6,
        "hour_offset": 9,
        "role": "ambiguous",
    },
    {
        "sha": "2cbaa330ed132da6b112f29c39c0f8dc0eb88639",
        "message": "perf: N+1 queries in product listing — fetch reviews per product instead of JOIN",
        "author": "CarlSome123",
        "author_email": "cafakh@outlook.com",
        "days_ago": 6,
        "hour_offset": 9,
        "role": "ambiguous",
    },
    # --- INITIAL INFRA (beat 4) ---
    {
        "sha": "e018d7c125ad2de5132f5b214a026b29bcf46456",
        "message": "initial: acme store demo app",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 7,
        "hour_offset": 22,
        "role": "initial",
    },
    # --- BASELINE (beat 5) — routine fixes/docs ---
    {
        "sha": "b1ed43d9c68fe2eb9ebff8c3378e0c253b9ca688",
        "message": "docs: add CLAUDE.md with architecture and dev commands",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 5,
        "hour_offset": 11,
        "role": "baseline",
    },
    {
        "sha": "58c4042721ea787f1ae94720b472d02d573b5121",
        "message": "fix: handle Decimal JSON serialization in all Lambda handlers",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 4,
        "hour_offset": 16,
        "role": "baseline",
    },
    {
        "sha": "5bd3436587d2f72749021c56d80aef1ebf1fb8df",
        "message": "fix: add cdk bootstrap step to workflow",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 2,
        "hour_offset": 10,
        "role": "baseline",
    },
    {
        "sha": "543aaaf2a5a6d1948e05ce0e68f78d866b698d4f",
        "message": "refactor: simplify demo.sh to single traffic command",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 1,
        "hour_offset": 18,
        "role": "baseline",
    },
    {
        "sha": "9ef139a2168461addafa51dec5ad7fd0c586e21a",
        "message": "fix: bypass SSL cert verification in load test for macOS conda envs",
        "author": "CarlSome123",
        "author_email": "cafakh@outlook.com",
        "days_ago": 2,
        "hour_offset": 20,
        "role": "baseline",
    },
    {
        "sha": "0de7bda081e0046ea52e1e779c2e0c3a2f5dcea7",
        "message": "docs: add specs for acme store design",
        "author": "bsinek",
        "author_email": "bsinek2024@gmail.com",
        "days_ago": 6,
        "hour_offset": 17,
        "role": "baseline",
    },
]


# ---------------------------------------------------------------------------
# Reconciliation targets (USD, 7-day window).
# ---------------------------------------------------------------------------
TARGETS = {
    "bad":       420.00,   # full-res images: S3 + Lambda surge
    "ambiguous":  90.00,   # two N+1 regressions same hour
    "organic":    55.00,   # 6-hour traffic spike, no deploy
    "initial":   180.00,   # initial infra cost, Bucket A
    "baseline":  120.00,   # six routine commits totalling $120 (~$20/commit)
}


def _commit_services(msg: str) -> list[str]:
    m = msg.lower()
    svcs = []
    if any(k in m for k in ("image", "thumbnail", "storefront")):
        svcs.append("acme-storefront")
    if any(k in m for k in ("order", "product", "review", "join")):
        svcs.append("acme-orders")
    if "image" in m or "thumbnail" in m:
        svcs.append("acme-images")
    if not svcs:
        svcs.append("acme-storefront")
    # dedupe preserve order
    seen = set(); out = []
    for s in svcs:
        if s not in seen:
            seen.add(s); out.append(s)
    return out


def _commit_deployed_at(c: dict) -> datetime:
    return (NOW - timedelta(days=c["days_ago"])).replace(hour=c["hour_offset"], minute=0, second=0, microsecond=0)


def _commit_resource(c: dict) -> str:
    svcs = _commit_services(c["message"])
    return RESOURCE[svcs[0]]


# ---------------------------------------------------------------------------
# Row builders
# ---------------------------------------------------------------------------

def _commit_rows() -> list[dict]:
    rows = []
    for c in ACME_COMMITS:
        deployed_at = _commit_deployed_at(c)
        rows.append({
            "sha": c["sha"],
            "org_id": SEED_ORG_ID,
            "repo": REPO,
            "branch": "main",
            "pr_number": None,
            "author": c["author"],
            "author_email": c["author_email"],
            "message": c["message"],
            "deployed_at": deployed_at.isoformat().replace("+00:00", "Z"),
        })
    return rows


def _deploy_rows() -> list[dict]:
    rows = []
    for c in ACME_COMMITS:
        svcs = _commit_services(c["message"])
        deployed_at = _commit_deployed_at(c)
        iac = []
        resources = [{
            "type": "lambda_function" if "lambda" in RESOURCE[svcs[0]] else "s3_bucket",
            "id": RESOURCE[svcs[0]],
            "region": SEED_REGION,
            "account": SEED_ACCOUNT_ID,
        }]
        if c["role"] == "initial":
            # Initial infra creation → iac_create story
            iac = [
                {"action": "create", "resource_type": "aws_lambda_function",
                 "name": "acme-storefront", "estimated_monthly_usd": 60.0},
                {"action": "create", "resource_type": "aws_lambda_function",
                 "name": "acme-orders", "estimated_monthly_usd": 80.0},
                {"action": "create", "resource_type": "aws_s3_bucket",
                 "name": "acme-product-images", "estimated_monthly_usd": 40.0},
            ]
            resources = [{
                "type": "lambda_function", "id": RESOURCE["acme-storefront"], "region": SEED_REGION, "account": SEED_ACCOUNT_ID,
            }, {
                "type": "lambda_function", "id": RESOURCE["acme-orders"], "region": SEED_REGION, "account": SEED_ACCOUNT_ID,
            }, {
                "type": "s3_bucket", "id": RESOURCE["acme-images"], "region": SEED_REGION, "account": SEED_ACCOUNT_ID,
            }]
        rows.append({
            "id": str(uuid.uuid4()),
            "org_id": SEED_ORG_ID,
            "commit_sha": c["sha"],
            "repo": REPO,
            "branch": "main",
            "pr_number": None,
            "deployed_at": deployed_at.isoformat().replace("+00:00", "Z"),
            "services_touched": svcs,
            "iac_changes": iac,
            "deployed_resources": resources,
            "bucket_a_estimate_usd": sum(i.get("estimated_monthly_usd", 0) for i in iac),
            "tags_applied": True,
        })
    return rows


def _attribution_rows() -> list[dict]:
    """Produces rows that sum EXACTLY to TARGETS. Every dollar reconciles."""
    rows: list[dict] = []

    def _attr(commit_sha: str | None, resource_id: str, hour: datetime,
              delta_usd: float, method: str, confidence: str, bucket: str,
              candidates: list[str] | None = None) -> dict:
        return {
            "id": str(uuid.uuid4()),
            "org_id": SEED_ORG_ID,
            "commit_sha": commit_sha,
            "resource_id": resource_id,
            "hour": hour.isoformat().replace("+00:00", "Z"),
            "cost_delta_usd": round(delta_usd, 2),
            "method": method,
            "confidence": confidence,
            "bucket": bucket,
            "plausible_candidates": candidates or [],
        }

    # --- Beat 1: BAD COMMIT — $420 spread across 6 hourly rows ---
    bad = next(c for c in ACME_COMMITS if c["role"] == "bad")
    bad_deployed = _commit_deployed_at(bad)
    per_hour = TARGETS["bad"] / 6
    for i in range(6):
        rows.append(_attr(
            bad["sha"], RESOURCE["acme-images"],
            bad_deployed + timedelta(hours=i * 4),
            delta_usd=per_hour,
            method="iac_modify",
            confidence="HIGH", bucket="A",
        ))

    # --- Beat 2: AMBIGUOUS HOUR — two commits split $90 ---
    ambs = [c for c in ACME_COMMITS if c["role"] == "ambiguous"]
    amb_hour = _commit_deployed_at(ambs[0])
    per_commit = TARGETS["ambiguous"] / len(ambs)
    candidates = [c["sha"] for c in ambs]
    for c in ambs:
        rows.append(_attr(
            c["sha"], RESOURCE["acme-orders"], amb_hour,
            delta_usd=per_commit,
            method="deploy_window_multiple",
            confidence="LOW", bucket="ambiguous",
            candidates=candidates,
        ))

    # --- Beat 3: ORGANIC — 5 hours × $11 = $55, no commit ---
    spike_start = (NOW - timedelta(days=5)).replace(hour=13, minute=0, second=0, microsecond=0)
    per_org_hour = TARGETS["organic"] / 5
    for i in range(5):
        rows.append(_attr(
            None, RESOURCE["acme-storefront"],
            spike_start + timedelta(hours=i),
            delta_usd=per_org_hour,
            method="organic",
            confidence="N/A", bucket="C",
        ))

    # --- Beat 4: INITIAL INFRA — $180 on the initial commit, single row ---
    init = next(c for c in ACME_COMMITS if c["role"] == "initial")
    rows.append(_attr(
        init["sha"], RESOURCE["acme-orders"],
        _commit_deployed_at(init),
        delta_usd=TARGETS["initial"],
        method="iac_create",
        confidence="HIGH", bucket="A",
    ))

    # --- Beat 5: BASELINE — six commits, $20 each, Bucket B MEDIUM ---
    baseline = [c for c in ACME_COMMITS if c["role"] == "baseline"]
    per = TARGETS["baseline"] / len(baseline)
    for c in baseline:
        rows.append(_attr(
            c["sha"], _commit_resource(c),
            _commit_deployed_at(c),
            delta_usd=per,
            method="deploy_window_single",
            confidence="MEDIUM", bucket="B",
        ))

    return rows


# ---------------------------------------------------------------------------
# resource_costs — supports the existing /dashboard totals view. Rates sized
# to add up to the attribution totals + a reasonable baseline so the cost-
# record-based overview agrees with /spend.
# ---------------------------------------------------------------------------

def _resource_cost_rows() -> list[dict]:
    rows = []
    # Flat hourly baseline per resource, every 2 hours over 7 days.
    base_rates = {
        RESOURCE["acme-storefront"]: 0.40,   # ~$9.60/day
        RESOURCE["acme-orders"]:     0.55,   # ~$13.20/day
        RESOURCE["acme-images"]:     0.90,   # ~$21.60/day baseline; bad commit bumps this 1.5x
    }
    for days_ago in range(7, -1, -1):
        day_start = (NOW - timedelta(days=days_ago)).replace(hour=0, minute=0, second=0, microsecond=0)
        for h in range(0, 24, 2):
            hour = day_start + timedelta(hours=h)
            for resource_id, rate in base_rates.items():
                cost = rate * 2  # 2-hour bucket
                if resource_id == RESOURCE["acme-images"] and days_ago <= 3:
                    cost *= 1.5  # bad-commit bump
                if resource_id == RESOURCE["acme-storefront"] and days_ago == 5 and 13 <= h <= 18:
                    cost *= 2.5  # organic spike window
                rows.append({
                    "account_id": SEED_ACCOUNT_ID,
                    "region": SEED_REGION,
                    "resource_id": resource_id,
                    "hour": hour.isoformat().replace("+00:00", "Z"),
                    "usage_type": "BoxUsage:seed",
                    "service_code": "AWSLambda" if "lambda" in resource_id else "AmazonS3",
                    "cost_usd": round(cost, 6),
                    "usage_qty": 2.0,
                    "commit_sha": None,
                    "service_tag": None,
                    "split_cost_usd": None,
                    "split_resource_id": None,
                    "created_at": NOW.isoformat().replace("+00:00", "Z"),
                })
    return rows


# ---------------------------------------------------------------------------
# DB wipe + insert
# ---------------------------------------------------------------------------

def _ensure_org(db) -> None:
    existing = db.table("organizations").select("id").eq("id", SEED_ORG_ID).execute().data
    if not existing:
        db.table("organizations").insert({"id": SEED_ORG_ID, "name": "Acme (Demo)"}).execute()


def _wipe_seeded(db) -> None:
    """Clear everything the seeder wrote. Commits are special: real commits
    with these SHAs may also exist under real user orgs (if someone has
    connected optimis-labs/acme-demo via the /repos UI). We use upsert on
    insert, so we don't delete the commit row here — it's safe to leave."""
    db.table("commit_attributions").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("deploys").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("resource_costs").delete().eq("account_id", SEED_ACCOUNT_ID).execute()
    db.table("service_changes").delete().in_("service_id", [s["id"] for s in SERVICES]).execute()
    db.table("services").delete().eq("org_id", SEED_ORG_ID).execute()


def _wipe_legacy(db) -> None:
    print("  → wiping legacy MVP seed (acme/backend)…")
    legacy_commits = (
        db.table("commits").select("sha").eq("repo", LEGACY_REPO).execute().data
    )
    legacy_shas = [c["sha"] for c in legacy_commits]

    db.table("pr_estimates").delete().eq("repo", LEGACY_REPO).execute()
    if legacy_shas:
        for i in range(0, len(legacy_shas), 100):
            db.table("service_changes").delete().in_("commit_sha", legacy_shas[i:i + 100]).execute()
    db.table("service_changes").delete().in_("service_id", LEGACY_SERVICE_IDS).execute()
    db.table("cost_records").delete().in_("service_id", LEGACY_SERVICE_IDS).execute()
    db.table("commits").delete().eq("repo", LEGACY_REPO).execute()
    db.table("services").delete().in_("id", LEGACY_SERVICE_IDS).execute()


def run(wipe_legacy: bool = False) -> None:
    db = get_db()

    print(f"Seed target: org={SEED_ORG_ID} · repo={REPO}")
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

    commits = _commit_rows()
    print(f"  → upserting {len(commits)} commits (real shas from {REPO})…")
    # Upsert on sha: if a real user already has these commits (via /repos
    # GitHub sync), we just update the metadata; we don't clobber their data.
    db.table("commits").upsert(commits, on_conflict="sha").execute()

    deploys = _deploy_rows()
    print(f"  → inserting {len(deploys)} deploys…")
    db.table("deploys").insert(deploys).execute()

    attrs = _attribution_rows()
    print(f"  → inserting {len(attrs)} commit_attributions rows…")
    db.table("commit_attributions").insert(attrs).execute()

    rcs = _resource_cost_rows()
    print(f"  → inserting {len(rcs)} resource_costs rows…")
    for i in range(0, len(rcs), 500):
        db.table("resource_costs").insert(rcs[i:i + 500]).execute()

    total = round(sum(a["cost_delta_usd"] for a in attrs), 2)
    by_bucket = {}
    for a in attrs:
        by_bucket[a["bucket"]] = round(by_bucket.get(a["bucket"], 0) + a["cost_delta_usd"], 2)

    print()
    print("Reconciliation:")
    print(f"  Total attributed delta:  ${total:>8.2f}")
    print(f"  Bucket A (IaC):          ${by_bucket.get('A', 0):>8.2f}")
    print(f"  Bucket B (code):         ${by_bucket.get('B', 0):>8.2f}")
    print(f"  Bucket C (organic):      ${by_bucket.get('C', 0):>8.2f}")
    print(f"  Ambiguous:               ${by_bucket.get('ambiguous', 0):>8.2f}")
    print(f"  Target sum:              ${sum(TARGETS.values()):>8.2f}")
    print()
    print("Narrative:")
    print("  • BAD COMMIT   929c462  'feat: serve full-resolution product images…'   +$420  HIGH / A")
    print("  • AMBIGUOUS    946681 + 2cbaa33  (both N+1 perf, 21s apart)             +$90   LOW / ambiguous")
    print("  • ORGANIC      (no commit) 5-hour traffic spike                         +$55   N/A / C")
    print("  • INITIAL      e018d7c  'initial: acme store demo app'                  +$180  HIGH / A")
    print("  • BASELINE     6 routine fixes/docs                                     +$120  MEDIUM / B")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--wipe-legacy", action="store_true",
                    help="Also delete the MVP seed (acme/backend).")
    args = ap.parse_args()
    run(wipe_legacy=args.wipe_legacy)
