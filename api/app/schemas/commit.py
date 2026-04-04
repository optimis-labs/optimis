from datetime import datetime
from pydantic import BaseModel


class CommitOut(BaseModel):
    sha: str
    author: str
    repo: str
    branch: str
    pr_number: int | None
    merged_at: datetime | None
    message: str

    model_config = {"from_attributes": True}


class CommitWithChange(CommitOut):
    service_id: str
    change_type: str
    estimated_delta_usd: float | None
    confidence: str | None
    files_changed: list[str]
