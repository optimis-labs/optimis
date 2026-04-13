import sys
import os
import random
from datetime import timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import get_db
from app.services.demo_data import (
    COMMITS_DATA,
    PR_ESTIMATES,
    RESOURCE_WEIGHTS,
    SERVICES,
    START,
    TODAY,
    _batch_insert,
    _daily_cost,
)


def seed():
    db = get_db()
    rng = random.Random(42)

    print("Clearing existing data...")
    db.table("pr_estimates").delete().gt("id", 0).execute()
    db.table("service_changes").delete().gt("id", 0).execute()
    db.table("cost_records").delete().gt("id", 0).execute()
    db.table("commits").delete().neq("sha", "").execute()
    db.table("services").delete().neq("id", "").execute()

    print("Seeding services...")
    db.table("services").insert([
        {"id": s["slug"], "name": s["name"], "team": s["team"],
         "repo_paths": s["repo_paths"], "aws_tags": s["aws_tags"]}
        for s in SERVICES
    ]).execute()

    print("Seeding cost records (90 days × 4 services × resources)...")
    cost_records = []
    for svc in SERVICES:
        weights = RESOURCE_WEIGHTS[svc["slug"]]
        for i in range(90):
            day = START + timedelta(days=i)
            total = _daily_cost(svc["slug"], day, rng)
            for resource_type, weight in weights.items():
                amount = round(total * weight, 4)
                cost_records.append({
                    "service_id": svc["slug"],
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
        rows = db.table("cost_records").select("amount_usd").eq("service_id", svc["slug"]).gte("date", cutoff).execute().data
        baseline = round(sum(float(r["amount_usd"]) for r in rows), 2)
        db.table("services").update({"cost_baseline": baseline}).eq("id", svc["slug"]).execute()

    print("Seeding commits and service changes...")
    commits = [{k: c[k] for k in ("sha", "author", "repo", "branch", "pr_number", "merged_at", "message")} for c in COMMITS_DATA]
    db.table("commits").insert(commits).execute()

    changes = [{
        "commit_sha": c["sha"],
        "service_id": c["service_slug"],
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
        row = db.table("services").select("name, cost_baseline").eq("id", svc["slug"]).single().execute().data
        print(f"  {row['name']}: ${float(row['cost_baseline']):,.2f}")


if __name__ == "__main__":
    seed()
