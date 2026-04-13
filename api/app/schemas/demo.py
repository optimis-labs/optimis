from pydantic import BaseModel


class DemoLoadResponse(BaseModel):
    services: int
    cost_records: int
    commits: int
    estimates: int
    repos: int


class DemoStatusResponse(BaseModel):
    loaded: bool
    services: int
    repos: int
