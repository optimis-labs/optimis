from pydantic import BaseModel


class ConnectRepoRequest(BaseModel):
    github_full_name: str  # "owner/repo"
    default_branch: str = "main"


class ConnectedRepoOut(BaseModel):
    id: int
    org_id: str
    github_full_name: str
    github_default_branch: str | None
    connected_at: str
    is_demo: bool = False
