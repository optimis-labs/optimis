"""connected_repos: relax to per-org UNIQUE for multi-org demo

Revision ID: 006
Revises: 005
Create Date: 2026-05-07

Migration 005 added a global UNIQUE(github_full_name) so a repo could only be
connected to one Optimis org. For demo purposes (multiple users connecting
the shared `acme/*` demo repos to their own orgs), this is too strict.

This reverts to the migration-002 shape: UNIQUE(org_id, github_full_name).
"""
from typing import Sequence, Union

from alembic import op


revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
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


def downgrade() -> None:
    op.create_unique_constraint(
        "uq_connected_repos_github_full_name",
        "connected_repos",
        ["github_full_name"],
    )
    op.drop_constraint(
        "uq_connected_repos",
        "connected_repos",
        type_="unique",
    )
