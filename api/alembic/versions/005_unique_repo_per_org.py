"""connected_repos: global UNIQUE on github_full_name

Revision ID: 005
Revises: 004
Create Date: 2026-04-26

Belt-and-braces with the application-level check in api/app/routes/repos.py
that already rejects connecting a repo any org has already connected.

Prior state: a `uq_connected_repos` UNIQUE(org_id, github_full_name) was added
in migration 002. That permitted the same repo across multiple orgs, which
caused duplicate ingest for `optimis-labs/acme-demo` across 3 orgs (since
cleaned up). This migration tightens the constraint to a single global UNIQUE
on github_full_name and drops the now-redundant composite uniqueness.

If duplicates remain, this migration will fail at constraint creation time —
investigate and resolve before retrying.
"""
from typing import Sequence, Union

from alembic import op


revision: str = "005"
down_revision: Union[str, None] = "004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add new global UNIQUE on github_full_name. Will fail if duplicates exist.
    op.create_unique_constraint(
        "uq_connected_repos_github_full_name",
        "connected_repos",
        ["github_full_name"],
    )
    # The composite (org_id, github_full_name) UNIQUE is now redundant.
    # Postgres auto-named the constraint when migration 002 created it.
    op.drop_constraint(
        "connected_repos_org_id_github_full_name_key",
        "connected_repos",
        type_="unique",
    )


def downgrade() -> None:
    op.create_unique_constraint(
        "uq_connected_repos",
        "connected_repos",
        ["org_id", "github_full_name"],
    )
    op.drop_constraint(
        "uq_connected_repos_github_full_name",
        "connected_repos",
        type_="unique",
    )
