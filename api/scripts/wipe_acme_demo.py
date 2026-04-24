"""One-command removal of the Acme demo seed.

Run when the demo is no longer needed (e.g. after signing real customer #1).

    cd api
    uv run python scripts/wipe_acme_demo.py

Deletes every row scoped to `org_acme_demo` / `seed-acme-demo`:
  - commit_attributions
  - deploys
  - resource_costs (by account_id)
  - service_changes (by seed service_ids)
  - commits (by org_id)
  - services (by org_id)
  - organizations (by id)

Safe: touches only the seed scope. Real user data is under different org_ids
and a different account_id, so nothing else is affected.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import get_db  # noqa: E402

SEED_ORG_ID = "org_acme_demo"
SEED_ACCOUNT_ID = "seed-acme-demo"
SEED_SERVICE_IDS = ["acme-api", "acme-worker", "acme-billing"]


def run() -> None:
    db = get_db()

    print(f"Wiping Acme demo seed (org_id={SEED_ORG_ID}, account_id={SEED_ACCOUNT_ID})…")

    counts = {}
    for table, col, val in [
        ("commit_attributions", "org_id", SEED_ORG_ID),
        ("deploys",              "org_id", SEED_ORG_ID),
        ("resource_costs",       "account_id", SEED_ACCOUNT_ID),
    ]:
        before = db.table(table).select(col, count="exact").eq(col, val).limit(1).execute().count or 0
        db.table(table).delete().eq(col, val).execute()
        counts[table] = before

    sc_before = (
        db.table("service_changes")
        .select("id", count="exact")
        .in_("service_id", SEED_SERVICE_IDS)
        .limit(1)
        .execute()
        .count or 0
    )
    db.table("service_changes").delete().in_("service_id", SEED_SERVICE_IDS).execute()
    counts["service_changes"] = sc_before

    commits_before = (
        db.table("commits").select("sha", count="exact").eq("org_id", SEED_ORG_ID).limit(1).execute().count or 0
    )
    db.table("commits").delete().eq("org_id", SEED_ORG_ID).execute()
    counts["commits"] = commits_before

    svcs_before = (
        db.table("services").select("id", count="exact").eq("org_id", SEED_ORG_ID).limit(1).execute().count or 0
    )
    db.table("services").delete().eq("org_id", SEED_ORG_ID).execute()
    counts["services"] = svcs_before

    # org_members first (FK), then organization row itself
    db.table("org_members").delete().eq("org_id", SEED_ORG_ID).execute()
    db.table("organizations").delete().eq("id", SEED_ORG_ID).execute()

    print("Removed:")
    for table, n in counts.items():
        print(f"  {table:25s} {n} rows")
    print(f"  organizations             1 row  (org_acme_demo)")
    print("Done. Dashboard now only shows real customer data.")


if __name__ == "__main__":
    run()
