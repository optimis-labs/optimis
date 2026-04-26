"""Drop stale seed commits (and dependent rows) from prod Supabase.

Conservative: deletes only commits whose `repo` is in SEED_REPOS. Real demo
data lives under `optimis-labs/acme-demo` and is preserved.

Usage:
    cd api
    uv run python scripts/drop_seed_commits.py             # dry-run (default)
    uv run python scripts/drop_seed_commits.py --apply     # actually delete

Order of deletes (FK-safe):
    1. commit_attributions WHERE commit_sha IN seed_shas
    2. service_changes      WHERE commit_sha IN seed_shas
    3. deploys              WHERE commit_sha IN seed_shas
    4. pr_estimates         WHERE commit_sha IN seed_shas (if column exists)
    5. commits              WHERE repo IN SEED_REPOS
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import get_db  # noqa: E402

SEED_REPOS = [
    "facebook/react",
    "langgenius/dify",
    "dylanzlatev/WiseWanderer",
]

# Tables that reference commits.sha. Order matters for FK safety.
DEPENDENT_TABLES = [
    ("commit_attributions", "commit_sha"),
    ("service_changes", "commit_sha"),
    ("deploys", "commit_sha"),
    ("pr_estimates", "commit_sha"),
]


def chunked(seq, size=100):
    for i in range(0, len(seq), size):
        yield seq[i:i + size]


def fetch_seed_shas(db) -> list[str]:
    shas: list[str] = []
    for repo in SEED_REPOS:
        res = db.table("commits").select("sha").eq("repo", repo).execute()
        shas.extend(row["sha"] for row in (res.data or []))
    return shas


def count_rows(db, table: str, column: str, shas: list[str]) -> int:
    if not shas:
        return 0
    total = 0
    for batch in chunked(shas):
        res = db.table(table).select("*", count="exact").in_(column, batch).limit(1).execute()
        total += res.count or 0
    return total


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true",
                    help="Actually run deletes. Default is dry-run.")
    args = ap.parse_args()

    db = get_db()
    shas = fetch_seed_shas(db)
    print(f"Found {len(shas)} seed commits across {len(SEED_REPOS)} repos:")
    for repo in SEED_REPOS:
        n = sum(1 for _ in db.table("commits").select("sha").eq("repo", repo).execute().data or [])
        print(f"  {repo}: {n}")

    if not shas:
        print("Nothing to do.")
        return

    print("\nDependent rows (will be deleted first):")
    plan: list[tuple[str, str, int]] = []
    for table, col in DEPENDENT_TABLES:
        try:
            n = count_rows(db, table, col, shas)
        except Exception as e:
            print(f"  {table}.{col}: SKIPPED ({e})")
            continue
        plan.append((table, col, n))
        print(f"  {table}.{col}: {n}")

    if not args.apply:
        print("\nDRY-RUN — no deletes performed. Re-run with --apply to execute.")
        return

    print("\n--apply set. Deleting...")
    for table, col, _ in plan:
        for batch in chunked(shas):
            db.table(table).delete().in_(col, batch).execute()
        print(f"  deleted from {table}")

    for repo in SEED_REPOS:
        db.table("commits").delete().eq("repo", repo).execute()
        print(f"  deleted commits where repo={repo}")

    print("\nDone.")


if __name__ == "__main__":
    main()
