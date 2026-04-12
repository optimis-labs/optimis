from pydantic import BaseModel


class UserOut(BaseModel):
    id: str
    email: str | None = None
    org_id: str
    org_name: str
