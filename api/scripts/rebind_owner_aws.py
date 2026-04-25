"""Bind a CUR-backed AWS account to a Supabase user's personal org.

Run after wiping the demo org, once the user has logged into the deployed app
at least once (so their personal org exists).

    cd api
    uv run python scripts/rebind_owner_aws.py --email bsinek2024@gmail.com
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from supabase import create_client  # noqa: E402

from app.config import settings  # noqa: E402
from app.database import get_db  # noqa: E402


def find_user_id_by_email(email: str) -> str:
    admin = create_client(settings.supabase_url, settings.supabase_service_key)
    users = admin.auth.admin.list_users()
    user = next((u for u in users if u.email == email), None)
    if user is None:
        raise SystemExit(
            f"No Supabase user found for {email}. Have them sign up and log into the app once first."
        )
    return user.id


def find_org_for_user(db, user_id: str) -> str:
    res = (
        db.table("org_members")
        .select("org_id")
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise SystemExit(
            f"No org found for user {user_id}. Have them log into the deployed app once first "
            "so the personal org is auto-created via the auth flow."
        )
    return res.data[0]["org_id"]


def run(email: str, aws_account_id: str, bucket: str, prefix: str, region: str) -> None:
    db = get_db()
    user_id = find_user_id_by_email(email)
    org_id = find_org_for_user(db, user_id)

    row = {
        "id": f"aws-{aws_account_id}",
        "org_id": org_id,
        "aws_account_id": aws_account_id,
        "cur_bucket": bucket,
        "cur_prefix": prefix,
        "cur_format": "parquet",
        "regions": [region],
        "split_cost_allocation_enabled": True,
        "status": "active",
    }
    db.table("connected_aws_accounts").upsert(row, on_conflict="org_id,aws_account_id").execute()
    db.table("connected_aws_accounts").update({"last_ingest_cursor": None}).eq("id", row["id"]).execute()
    print(f"Bound AWS {aws_account_id} → org {org_id} ({email}).")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--aws-account-id", default="160631388992")
    ap.add_argument("--bucket", default="acme-store-cur")
    ap.add_argument("--prefix", default="cur2/acme-cur-v2/data/")
    ap.add_argument("--region", default="us-east-1")
    args = ap.parse_args()
    run(args.email, args.aws_account_id, args.bucket, args.prefix, args.region)
