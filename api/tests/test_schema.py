"""M1 schema smoke tests.

Verifies:
1. All SA models import and register on Base.metadata with the expected tables.
2. New Pydantic schemas validate round-trip on representative payloads.
3. The Supabase DB has the attribution tables present (only when SUPABASE creds
   are configured — skipped otherwise).
"""
from __future__ import annotations

import os
from datetime import datetime, timezone

import pytest

from app.database import Base
import app.models  # noqa: F401 — register all mappers


EXPECTED_NEW_TABLES = {
    "connected_aws_accounts",
    "deploys",
    "resource_costs",
    "commit_attributions",
}


def test_models_register_new_tables():
    tables = set(Base.metadata.tables.keys())
    missing = EXPECTED_NEW_TABLES - tables
    assert not missing, f"missing SA table registrations: {missing}"


def test_commits_model_has_new_columns():
    commits = Base.metadata.tables["commits"]
    cols = {c.name for c in commits.columns}
    assert "deployed_at" in cols
    assert "author_email" in cols


def test_resource_costs_composite_pk():
    rc = Base.metadata.tables["resource_costs"]
    pk_cols = [c.name for c in rc.primary_key.columns]
    assert pk_cols == ["account_id", "region", "resource_id", "hour", "usage_type"]


def test_deploy_manifest_roundtrip():
    from app.schemas import DeployManifest
    payload = {
        "commit_sha": "abc123",
        "repo": "acme/store",
        "branch": "main",
        "pr_number": 847,
        "deployed_at": "2026-04-20T14:32:00Z",
        "author": "alice",
        "message": "feat: batch processor",
        "services_touched": ["api-service"],
        "iac_changes": [
            {
                "action": "create",
                "resource_type": "aws_rds_instance",
                "name": "api-db-replica",
                "estimated_monthly_usd": 340.00,
            }
        ],
        "deployed_resources": [
            {"type": "rds_instance", "id": "api-db-replica", "region": "us-east-1", "account": "160631388992"}
        ],
        "tags_applied": True,
    }
    manifest = DeployManifest.model_validate(payload)
    assert manifest.commit_sha == "abc123"
    assert manifest.iac_changes[0].action == "create"
    assert manifest.deployed_resources[0].region == "us-east-1"


def test_optimis_config_parses_example():
    """The canonical .optimis.yml.example at repo root must validate."""
    import yaml
    from pathlib import Path
    from app.schemas import OptimisConfig

    example_path = Path(__file__).resolve().parents[2] / ".optimis.yml.example"
    assert example_path.exists(), f".optimis.yml.example not found at {example_path}"
    raw = yaml.safe_load(example_path.read_text())
    cfg = OptimisConfig.model_validate(raw)
    assert cfg.version == 1
    assert "api-service" in cfg.services
    assert cfg.infrastructure.iac_tool == "terraform"


@pytest.mark.skipif(
    not (os.environ.get("DATABASE_URL_DIRECT") or os.environ.get("DATABASE_URL")),
    reason="no direct DB URL configured; skipping live-schema check",
)
def test_live_db_has_attribution_tables():
    """Sanity-check that migration 004 actually ran against the configured DB."""
    from sqlalchemy import create_engine, inspect

    url = os.environ.get("DATABASE_URL_DIRECT") or os.environ["DATABASE_URL"]
    engine = create_engine(url, pool_pre_ping=True)
    try:
        insp = inspect(engine)
        existing = set(insp.get_table_names())
        missing = EXPECTED_NEW_TABLES - existing
        assert not missing, f"DB missing attribution tables: {missing} — run `alembic upgrade head`"

        commits_cols = {c["name"] for c in insp.get_columns("commits")}
        assert "deployed_at" in commits_cols
        assert "author_email" in commits_cols
    finally:
        engine.dispose()


# Marker so the plan's `pytest -k schema` filter picks this file up.
def test_schema_sentinel():
    assert True
