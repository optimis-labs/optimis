from pydantic import BaseModel


class RepoSyncResult(BaseModel):
    repo: str
    commits: int
    estimates: int
    services: int
    cost_records: int
