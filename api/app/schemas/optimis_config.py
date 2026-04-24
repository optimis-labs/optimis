"""Pydantic model for .optimis.yml — customer-declared service → AWS resource map.

Schema mirrors .optimis.yml.example at repo root. Parsed by the GitHub Action
(record mode, M2) and the attribution engine (M5). See
docs/plans/attribution-engine.md §4.1.
"""
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class ServiceAwsMap(BaseModel):
    ecs_services: list[str] = Field(default_factory=list)
    rds_instances: list[str] = Field(default_factory=list)
    lambda_functions: list[str] = Field(default_factory=list)
    s3_buckets: list[str] = Field(default_factory=list)
    sqs_queues: list[str] = Field(default_factory=list)
    tags_match: list[dict[str, str]] = Field(default_factory=list)


class ServiceConfig(BaseModel):
    paths: list[str]
    aws: ServiceAwsMap = Field(default_factory=ServiceAwsMap)


class AttributionConfig(BaseModel):
    threshold_alert_usd: float = 500.0
    organic_bucket_label: str = "Baseline growth"
    confidence_floor: Literal["low", "medium", "high"] = "low"


class InfrastructureConfig(BaseModel):
    iac_tool: Literal["terraform", "cdk", "pulumi", "none"] = "none"
    terraform_plan_artifact: str | None = None


class OptimisConfig(BaseModel):
    """Root schema of .optimis.yml."""
    version: Literal[1]
    services: dict[str, ServiceConfig]
    attribution: AttributionConfig = Field(default_factory=AttributionConfig)
    infrastructure: InfrastructureConfig = Field(default_factory=InfrastructureConfig)
