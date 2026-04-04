from datetime import datetime
from typing import Any
from pydantic import BaseModel


class ServiceCreate(BaseModel):
    id: str
    name: str
    team: str
    repo_paths: list[str] = []
    aws_tags: list[dict[str, str]] = []


class ServiceUpdate(BaseModel):
    name: str | None = None
    team: str | None = None
    repo_paths: list[str] | None = None
    aws_tags: list[dict[str, str]] | None = None


class ServiceOut(BaseModel):
    id: str
    name: str
    team: str
    repo_paths: list[Any]
    aws_tags: list[Any]
    cost_baseline: float | None
    created_at: datetime

    model_config = {"from_attributes": True}
