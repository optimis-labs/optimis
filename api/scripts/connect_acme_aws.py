"""M4.1 — Register Acme's AWS account in `connected_aws_accounts`.

Idempotent: re-running upserts on the (org_id, aws_account_id) unique index.

    uv run python scripts/connect_acme_aws.py
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import get_db  # noqa: E402


ACCOUNT = {
    "id": "aws-acme-prod",
    "org_id": "org_acme_demo",
    "aws_account_id": "160631388992",
    "role_arn": None,
    "cur_bucket": "acme-store-cur",
    "cur_prefix": "cur2/acme-cur-v2/data/",
    "cur_format": "parquet",
    "regions": ["us-east-1"],
    "split_cost_allocation_enabled": True,
    "status": "active",
}


def run() -> None:
    db = get_db()
    print(f"Connecting AWS account {ACCOUNT['aws_account_id']} to org {ACCOUNT['org_id']}…")
    db.table("connected_aws_accounts").upsert(
        ACCOUNT, on_conflict="org_id,aws_account_id"
    ).execute()
    res = (
        db.table("connected_aws_accounts")
        .select("id,org_id,aws_account_id,cur_bucket,cur_prefix,status")
        .eq("org_id", ACCOUNT["org_id"])
        .eq("aws_account_id", ACCOUNT["aws_account_id"])
        .execute()
    )
    print("  →", res.data[0] if res.data else "<not found after upsert>")


if __name__ == "__main__":
    run()
