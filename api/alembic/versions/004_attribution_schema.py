"""attribution: connected_aws_accounts, deploys, resource_costs, commit_attributions

Revision ID: 004
Revises: 003
Create Date: 2026-04-24

Introduces the attribution-engine schema per docs/plans/attribution-engine.md §4.5.
Sprint 1 note: resource_costs is kept as a single (non-partitioned) table. Monthly
partitioning deferred — Alembic + Supabase make declarative PARTITION BY awkward,
and Sprint 1 volume is trivial. Revisit when row count warrants it.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "004"
down_revision: Union[str, None] = "003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # --- commits: first-deploy watermark + richer author identity --------------
    op.add_column("commits", sa.Column("deployed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("commits", sa.Column("author_email", sa.Text(), nullable=True))

    # --- connected_aws_accounts ------------------------------------------------
    op.create_table(
        "connected_aws_accounts",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("aws_account_id", sa.Text(), nullable=False),
        sa.Column("role_arn", sa.Text(), nullable=True),
        sa.Column("cur_bucket", sa.Text(), nullable=False),
        sa.Column("cur_prefix", sa.Text(), nullable=False),
        sa.Column("cur_format", sa.Text(), nullable=False, server_default="parquet"),  # parquet | csv_gz
        sa.Column("regions", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("split_cost_allocation_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("last_ingest_cursor", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_ingest_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="connecting"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("org_id", "aws_account_id", name="uq_connected_aws_accounts_org_acct"),
    )

    # --- deploys ---------------------------------------------------------------
    op.create_table(
        "deploys",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True),
        sa.Column("commit_sha", sa.Text(), sa.ForeignKey("commits.sha"), nullable=False),
        sa.Column("repo", sa.Text(), nullable=False),
        sa.Column("branch", sa.Text(), nullable=False),
        sa.Column("pr_number", sa.Integer(), nullable=True),
        sa.Column("deployed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("services_touched", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("iac_changes", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("deployed_resources", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("bucket_a_estimate_usd", sa.Numeric(12, 2), nullable=True),
        sa.Column("tags_applied", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_deploys_org_deployed_at", "deploys", ["org_id", sa.text("deployed_at DESC")])
    op.create_index("ix_deploys_commit_sha", "deploys", ["commit_sha"])
    op.create_index(
        "ix_deploys_deployed_resources_gin",
        "deploys",
        ["deployed_resources"],
        postgresql_using="gin",
    )

    # --- resource_costs --------------------------------------------------------
    # Composite PK per §4.5. No source/confidence_kind columns (dual-track design dropped).
    op.create_table(
        "resource_costs",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("region", sa.Text(), nullable=False),
        sa.Column("resource_id", sa.Text(), nullable=False),
        sa.Column("hour", sa.DateTime(timezone=True), nullable=False),
        sa.Column("usage_type", sa.Text(), nullable=False),
        sa.Column("service_code", sa.Text(), nullable=True),
        sa.Column("cost_usd", sa.Numeric(14, 6), nullable=False),
        sa.Column("usage_qty", sa.Numeric(18, 6), nullable=True),
        sa.Column("commit_sha", sa.Text(), nullable=True),
        sa.Column("service_tag", sa.Text(), nullable=True),
        sa.Column("split_cost_usd", sa.Numeric(14, 6), nullable=True),
        sa.Column("split_resource_id", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint(
            "account_id", "region", "resource_id", "hour", "usage_type",
            name="pk_resource_costs",
        ),
    )
    op.create_index("ix_resource_costs_hour", "resource_costs", [sa.text("hour DESC")])
    op.create_index("ix_resource_costs_commit_sha", "resource_costs", ["commit_sha"])
    op.create_index("ix_resource_costs_service_code_hour", "resource_costs", ["service_code", sa.text("hour DESC")])

    # --- commit_attributions ---------------------------------------------------
    op.create_table(
        "commit_attributions",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True),
        sa.Column("commit_sha", sa.Text(), sa.ForeignKey("commits.sha"), nullable=True),  # null for organic
        sa.Column("resource_id", sa.Text(), nullable=False),
        sa.Column("hour", sa.DateTime(timezone=True), nullable=False),
        sa.Column("cost_delta_usd", sa.Numeric(14, 6), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),      # split_cost_allocation | iac_create | deploy_window_single | deploy_window_multiple | organic | seeded_*
        sa.Column("confidence", sa.Text(), nullable=False),  # HIGH | MEDIUM | LOW | N/A
        sa.Column("bucket", sa.Text(), nullable=False),      # A | B | C | ambiguous
        sa.Column("plausible_candidates", postgresql.JSONB(), nullable=True, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_commit_attributions_org_hour", "commit_attributions", ["org_id", sa.text("hour DESC")])
    op.create_index("ix_commit_attributions_commit_sha", "commit_attributions", ["commit_sha"])
    op.create_index("ix_commit_attributions_resource_hour", "commit_attributions", ["resource_id", "hour"])


def downgrade() -> None:
    op.drop_index("ix_commit_attributions_resource_hour", table_name="commit_attributions")
    op.drop_index("ix_commit_attributions_commit_sha", table_name="commit_attributions")
    op.drop_index("ix_commit_attributions_org_hour", table_name="commit_attributions")
    op.drop_table("commit_attributions")

    op.drop_index("ix_resource_costs_service_code_hour", table_name="resource_costs")
    op.drop_index("ix_resource_costs_commit_sha", table_name="resource_costs")
    op.drop_index("ix_resource_costs_hour", table_name="resource_costs")
    op.drop_table("resource_costs")

    op.drop_index("ix_deploys_deployed_resources_gin", table_name="deploys")
    op.drop_index("ix_deploys_commit_sha", table_name="deploys")
    op.drop_index("ix_deploys_org_deployed_at", table_name="deploys")
    op.drop_table("deploys")

    op.drop_table("connected_aws_accounts")

    op.drop_column("commits", "author_email")
    op.drop_column("commits", "deployed_at")
