"""
Acme Corp demo seed data.
Run: uv run python -m seed.seed

Stories:
- auth-service: spike Mar 15 (N+1 query, +40% for 3 days)
- payment-api: steady growth (new payment provider)
- media-pipeline: volatile (batch processing)
- notification-svc: flat and boring (healthy baseline)
"""
import random
import sys
import os
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import get_db

random.seed(42)

TODAY = date(2026, 4, 4)
START = TODAY - timedelta(days=90)

SERVICES = [
    {
        "id": "auth-service",
        "name": "Auth Service",
        "team": "Identity",
        "repo_paths": ["backend/services/auth/", "infra/modules/auth/"],
        "aws_tags": [{"service": "auth"}, {"team": "identity"}],
        "daily_base": 76.0,
    },
    {
        "id": "payment-api",
        "name": "Payment API",
        "team": "Payments",
        "repo_paths": ["backend/services/payments/", "infra/modules/payments/"],
        "aws_tags": [{"service": "payments"}],
        "daily_base": 136.0,
    },
    {
        "id": "media-pipeline",
        "name": "Media Pipeline",
        "team": "Platform",
        "repo_paths": ["backend/services/media/", "infra/jobs/media/"],
        "aws_tags": [{"service": "media"}],
        "daily_base": 66.0,
    },
    {
        "id": "notification-svc",
        "name": "Notification Service",
        "team": "Platform",
        "repo_paths": ["backend/services/notifications/"],
        "aws_tags": [{"service": "notifications"}],
        "daily_base": 15.0,
    },
]

RESOURCE_WEIGHTS = {
    "auth-service":     {"EC2": 0.55, "RDS": 0.35, "Lambda": 0.07, "S3": 0.03},
    "payment-api":      {"EC2": 0.45, "RDS": 0.40, "Lambda": 0.10, "S3": 0.05},
    "media-pipeline":   {"EC2": 0.20, "S3": 0.45, "Lambda": 0.30, "RDS": 0.05},
    "notification-svc": {"Lambda": 0.60, "SQS": 0.30, "S3": 0.10},
}


def daily_cost(service_id: str, day: date) -> float:
    svc = next(s for s in SERVICES if s["id"] == service_id)
    base = svc["daily_base"]

    if service_id == "auth-service":
        spike_date = date(2026, 3, 15)
        delta = (day - spike_date).days
        if -1 <= delta <= 2:
            base *= 1.40
        base *= random.uniform(0.92, 1.08)

    elif service_id == "payment-api":
        progress = (day - START).days / 90
        base = 136 + (193 - 136) * progress
        base *= random.uniform(0.95, 1.05)

    elif service_id == "media-pipeline":
        dow = day.weekday()
        if dow in (1, 4):
            base *= random.uniform(2.5, 4.5)
        else:
            base *= random.uniform(0.5, 1.1)

    elif service_id == "notification-svc":
        base *= random.uniform(0.97, 1.03)

    return round(base, 4)


COMMITS_DATA = [
    {
        "sha": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
        "author": "sarah.chen@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 142,
        "merged_at": datetime(2026, 3, 14, 18, 30, tzinfo=timezone.utc).isoformat(),
        "message": "perf: optimize user session lookups for token validation",
        "service_id": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/session.py", "backend/services/auth/middleware.py"],
        "estimated_delta_usd": 920.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1",
        "author": "marcus.kim@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 143,
        "merged_at": datetime(2026, 3, 16, 11, 0, tzinfo=timezone.utc).isoformat(),
        "message": "fix: revert session query — caused N+1, spiked RDS costs 40%",
        "service_id": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/session.py"],
        "estimated_delta_usd": -850.0,
        "estimation_method": "baseline_pct",
        "confidence": "high",
    },
    {
        "sha": "c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
        "author": "priya.patel@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 130,
        "merged_at": datetime(2026, 2, 1, 14, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add Stripe as secondary payment processor",
        "service_id": "payment-api",
        "change_type": "application",
        "files_changed": ["backend/services/payments/stripe_client.py", "backend/services/payments/router.py", "infra/modules/payments/variables.tf"],
        "estimated_delta_usd": 480.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "medium",
    },
    {
        "sha": "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3",
        "author": "priya.patel@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 138,
        "merged_at": datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add payment retry queue with exponential backoff",
        "service_id": "payment-api",
        "change_type": "infra",
        "files_changed": ["infra/modules/payments/sqs.tf", "backend/services/payments/retry.py"],
        "estimated_delta_usd": 620.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4",
        "author": "jake.torres@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 119,
        "merged_at": datetime(2026, 1, 20, 16, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add 4K video transcoding pipeline",
        "service_id": "media-pipeline",
        "change_type": "infra",
        "files_changed": ["infra/jobs/media/transcoding.tf", "backend/services/media/transcoder.py"],
        "estimated_delta_usd": 1200.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "low",
    },
    {
        "sha": "f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5",
        "author": "jake.torres@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 135,
        "merged_at": datetime(2026, 2, 28, 10, 0, tzinfo=timezone.utc).isoformat(),
        "message": "perf: batch S3 uploads to reduce API calls",
        "service_id": "media-pipeline",
        "change_type": "application",
        "files_changed": ["backend/services/media/uploader.py"],
        "estimated_delta_usd": -340.0,
        "estimation_method": "baseline_pct",
        "confidence": "medium",
    },
    {
        "sha": "a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6",
        "author": "sarah.chen@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 111,
        "merged_at": datetime(2026, 1, 10, 12, 0, tzinfo=timezone.utc).isoformat(),
        "message": "chore: upgrade notification-svc Lambda runtime to Python 3.12",
        "service_id": "notification-svc",
        "change_type": "config",
        "files_changed": ["infra/modules/notifications/lambda.tf"],
        "estimated_delta_usd": 12.0,
        "estimation_method": "baseline_pct (2% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7",
        "author": "marcus.kim@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 145,
        "merged_at": datetime(2026, 3, 22, 14, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add OAuth2 PKCE flow for mobile clients",
        "service_id": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/oauth.py", "backend/services/auth/pkce.py"],
        "estimated_delta_usd": 95.0,
        "estimation_method": "baseline_pct (5% of 30d billing)",
        "confidence": "medium",
    },
    {
        "sha": "c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8",
        "author": "priya.patel@acme.com",
        "repo": "acme/backend",
        "branch": "main",
        "pr_number": 148,
        "merged_at": datetime(2026, 3, 28, 9, 30, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add payment analytics dashboard backend",
        "service_id": "payment-api",
        "change_type": "application",
        "files_changed": ["backend/services/payments/analytics.py", "backend/services/payments/reports.py"],
        "estimated_delta_usd": 310.0,
        "estimation_method": "baseline_pct (5% of 30d billing)",
        "confidence": "high",
    },
]

PR_ESTIMATES = [
    {"repo": "acme/backend", "pr_number": 142, "total_delta_usd": 920.0,  "gate_status": "fail", "comment_posted": True,  "actual_delta_usd": 940.0},
    {"repo": "acme/backend", "pr_number": 143, "total_delta_usd": -850.0, "gate_status": "pass", "comment_posted": True,  "actual_delta_usd": -820.0},
    {"repo": "acme/backend", "pr_number": 130, "total_delta_usd": 480.0,  "gate_status": "pass", "comment_posted": True,  "actual_delta_usd": 510.0},
    {"repo": "acme/backend", "pr_number": 138, "total_delta_usd": 620.0,  "gate_status": "fail", "comment_posted": True,  "actual_delta_usd": None},
    {"repo": "acme/backend", "pr_number": 148, "total_delta_usd": 310.0,  "gate_status": "pass", "comment_posted": True,  "actual_delta_usd": None},
]


def _batch_insert(db, table: str, rows: list[dict], size: int = 200):
    for i in range(0, len(rows), size):
        db.table(table).insert(rows[i:i + size]).execute()


def seed():
    db = get_db()

    print("Clearing existing data...")
    db.table("pr_estimates").delete().gt("id", 0).execute()
    db.table("service_changes").delete().gt("id", 0).execute()
    db.table("cost_records").delete().gt("id", 0).execute()
    db.table("commits").delete().neq("sha", "").execute()
    db.table("services").delete().neq("id", "").execute()

    print("Seeding services...")
    db.table("services").insert([
        {"id": s["id"], "name": s["name"], "team": s["team"],
         "repo_paths": s["repo_paths"], "aws_tags": s["aws_tags"]}
        for s in SERVICES
    ]).execute()

    print("Seeding cost records (90 days × 4 services × resources)...")
    cost_records = []
    service_totals: dict[str, float] = {s["id"]: 0.0 for s in SERVICES}

    for svc in SERVICES:
        weights = RESOURCE_WEIGHTS[svc["id"]]
        for i in range(90):
            day = START + timedelta(days=i)
            total = daily_cost(svc["id"], day)
            service_totals[svc["id"]] += total
            for resource_type, weight in weights.items():
                amount = round(total * weight, 4)
                cost_records.append({
                    "service_id": svc["id"],
                    "date": str(day),
                    "amount_usd": amount,
                    "resource_type": resource_type,
                    "usage_qty": round(amount / 0.025, 2),
                    "unit_cost": 0.025,
                })

    _batch_insert(db, "cost_records", cost_records)

    print("Updating 30-day cost baselines...")
    cutoff = str(TODAY - timedelta(days=30))
    for svc in SERVICES:
        rows = db.table("cost_records").select("amount_usd").eq("service_id", svc["id"]).gte("date", cutoff).execute().data
        baseline = round(sum(float(r["amount_usd"]) for r in rows), 2)
        db.table("services").update({"cost_baseline": baseline}).eq("id", svc["id"]).execute()

    print("Seeding commits and service changes...")
    commits = [{k: c[k] for k in ("sha", "author", "repo", "branch", "pr_number", "merged_at", "message")} for c in COMMITS_DATA]
    db.table("commits").insert(commits).execute()

    changes = [{
        "commit_sha": c["sha"],
        "service_id": c["service_id"],
        "files_changed": c["files_changed"],
        "change_type": c["change_type"],
        "estimated_delta_usd": c["estimated_delta_usd"],
        "estimation_method": c["estimation_method"],
        "confidence": c["confidence"],
    } for c in COMMITS_DATA]
    db.table("service_changes").insert(changes).execute()

    print("Seeding PR estimates...")
    db.table("pr_estimates").insert(PR_ESTIMATES).execute()

    print(f"\nSeed complete!")
    print(f"  Services:     {len(SERVICES)}")
    print(f"  Cost records: {len(cost_records)}")
    print(f"  Commits:      {len(COMMITS_DATA)}")
    print(f"  PR estimates: {len(PR_ESTIMATES)}")
    print("\n30-day baselines:")
    for svc in SERVICES:
        row = db.table("services").select("name, cost_baseline").eq("id", svc["id"]).single().execute().data
        print(f"  {row['name']}: ${float(row['cost_baseline']):,.2f}")


if __name__ == "__main__":
    seed()
