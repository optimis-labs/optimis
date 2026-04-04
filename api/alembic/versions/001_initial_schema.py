"""initial schema

Revision ID: 001
Revises:
Create Date: 2026-04-04

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "services",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("team", sa.Text(), nullable=False),
        sa.Column("repo_paths", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("aws_tags", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("cost_baseline", sa.Numeric(12, 2), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "cost_records",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("service_id", sa.Text(), sa.ForeignKey("services.id"), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("amount_usd", sa.Numeric(12, 4), nullable=False),
        sa.Column("resource_type", sa.Text(), nullable=False),
        sa.Column("usage_qty", sa.Numeric(16, 4), nullable=True),
        sa.Column("unit_cost", sa.Numeric(12, 6), nullable=True),
        sa.UniqueConstraint("service_id", "date", "resource_type", name="uq_cost_records"),
    )

    op.create_table(
        "commits",
        sa.Column("sha", sa.Text(), primary_key=True),
        sa.Column("author", sa.Text(), nullable=False),
        sa.Column("repo", sa.Text(), nullable=False),
        sa.Column("branch", sa.Text(), nullable=False),
        sa.Column("pr_number", sa.Integer(), nullable=True),
        sa.Column("merged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
    )

    op.create_table(
        "service_changes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("commit_sha", sa.Text(), sa.ForeignKey("commits.sha"), nullable=False),
        sa.Column("service_id", sa.Text(), sa.ForeignKey("services.id"), nullable=False),
        sa.Column("files_changed", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("change_type", sa.Text(), nullable=False),
        sa.Column("estimated_delta_usd", sa.Numeric(12, 2), nullable=True),
        sa.Column("estimation_method", sa.Text(), nullable=True),
        sa.Column("confidence", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("commit_sha", "service_id", name="uq_service_changes"),
    )

    op.create_table(
        "pr_estimates",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("repo", sa.Text(), nullable=False),
        sa.Column("pr_number", sa.Integer(), nullable=False),
        sa.Column("total_delta_usd", sa.Numeric(12, 2), nullable=True),
        sa.Column("gate_status", sa.Text(), nullable=False, server_default="pass"),
        sa.Column("comment_posted", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("estimated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("actual_delta_usd", sa.Numeric(12, 2), nullable=True),
        sa.UniqueConstraint("repo", "pr_number", name="uq_pr_estimates"),
    )


def downgrade() -> None:
    op.drop_table("pr_estimates")
    op.drop_table("service_changes")
    op.drop_table("commits")
    op.drop_table("cost_records")
    op.drop_table("services")
