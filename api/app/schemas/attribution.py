"""Pydantic schemas for attribution-engine tables + ingest payloads.

Wire-level shapes for the new tables introduced in migration 004 and the
/v1/ingest/deploy endpoint (§4.2 attribution-engine.md).
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


# --- ConnectedAwsAccount --------------------------------------------------

class ConnectedAwsAccountOut(BaseModel):
    id: str
    org_id: str
    aws_account_id: str
    role_arn: str | None
    cur_bucket: str
    cur_prefix: str
    cur_format: str
    regions: list[str]
    split_cost_allocation_enabled: bool
    last_ingest_cursor: datetime | None
    last_ingest_at: datetime | None
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Deploy manifest (POST /v1/ingest/deploy payload) ---------------------

class IacChange(BaseModel):
    action: Literal["create", "modify", "destroy"]
    resource_type: str
    name: str
    attribute: str | None = None
    from_: str | int | float | None = Field(default=None, alias="from")
    to: str | int | float | None = None
    estimated_monthly_usd: float | None = None

    model_config = {"populate_by_name": True}


class DeployedResource(BaseModel):
    type: str
    id: str
    region: str
    account: str


class ResourceLineage(BaseModel):
    """Per-resource lineage: which commit introduced this CDK construct, when
    was it last modified, what file:line in the customer's IaC defines it.
    Computed customer-side via `git blame` in record_deploy.py."""
    resource_id: str
    construct_id: str | None = None
    file_path: str | None = None
    line: int | None = None
    introduced_by_commit_sha: str | None = None
    introduced_commit_message: str | None = None
    last_modified_by_commit_sha: str | None = None
    last_modified_commit_message: str | None = None


class DeployManifest(BaseModel):
    """POST body of /v1/ingest/deploy — sent by the GitHub Action in record mode."""
    commit_sha: str
    repo: str
    branch: str
    pr_number: int | None = None
    deployed_at: datetime
    author: str
    author_email: str | None = None
    message: str
    services_touched: list[str] = Field(default_factory=list)
    iac_changes: list[IacChange] = Field(default_factory=list)
    deployed_resources: list[DeployedResource] = Field(default_factory=list)
    resource_lineage: list[ResourceLineage] = Field(default_factory=list)
    tags_applied: bool = False


class DeployOut(BaseModel):
    id: str
    commit_sha: str
    repo: str
    branch: str
    pr_number: int | None
    deployed_at: datetime
    services_touched: list[str]
    iac_changes: list[dict]
    deployed_resources: list[dict]
    bucket_a_estimate_usd: float | None
    tags_applied: bool
    created_at: datetime

    model_config = {"from_attributes": True}


# --- ResourceCost (internal; mostly written by CUR ingest) ----------------

class ResourceCostOut(BaseModel):
    account_id: str
    region: str
    resource_id: str
    hour: datetime
    usage_type: str
    service_code: str | None
    cost_usd: float
    usage_qty: float | None
    commit_sha: str | None
    service_tag: str | None
    split_cost_usd: float | None
    split_resource_id: str | None

    model_config = {"from_attributes": True}


# --- CommitAttribution ----------------------------------------------------

Confidence = Literal["HIGH", "MEDIUM", "LOW", "N/A"]
Bucket = Literal["A", "B", "C", "ambiguous"]
Method = Literal[
    "split_cost_allocation",
    "iac_create",
    "deploy_window_single",
    "deploy_window_multiple",
    "organic",
]


class CommitAttributionOut(BaseModel):
    id: str
    commit_sha: str | None
    resource_id: str
    hour: datetime
    cost_delta_usd: float
    method: str
    confidence: str
    bucket: str
    plausible_candidates: list[str]
    created_at: datetime

    model_config = {"from_attributes": True}


class AttributionRanked(BaseModel):
    """Row on /dashboard/spend — joined with commit + service metadata."""
    commit_sha: str | None
    pr_number: int | None
    author: str | None
    message: str | None
    cost_delta_usd: float
    method: str
    confidence: str
    bucket: str
    service_id: str | None
    plausible_candidates: list[str] = Field(default_factory=list)


class SpendSummary(BaseModel):
    range: str
    total_usd: float
    prev_total_usd: float
    delta_usd: float
    pct_change: float
    top_commits: list[AttributionRanked]
    organic_usd: float
