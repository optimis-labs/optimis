"""auth: organizations, members, connected repos, org_id FKs

Revision ID: 002
Revises: 001
Create Date: 2026-04-12
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "organizations",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "org_members",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False, server_default="owner"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("org_id", "user_id", name="uq_org_members"),
    )

    op.create_table(
        "connected_repos",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("github_full_name", sa.Text(), nullable=False),
        sa.Column("github_default_branch", sa.Text(), nullable=True, server_default="main"),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("org_id", "github_full_name", name="uq_connected_repos"),
    )

    # Add org_id to existing tables (nullable for backward compat with seed data)
    op.add_column("services", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))
    op.add_column("commits", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))
    op.add_column("pr_estimates", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))


def downgrade() -> None:
    op.drop_column("pr_estimates", "org_id")
    op.drop_column("commits", "org_id")
    op.drop_column("services", "org_id")
    op.drop_table("connected_repos")
    op.drop_table("org_members")
    op.drop_table("organizations")
