from fastapi import APIRouter, Depends
from supabase import Client

from app.auth import get_current_user, get_current_org
from app.database import get_db
from app.schemas.auth import UserOut

router = APIRouter(tags=["auth"])


@router.get("/me", response_model=UserOut)
def get_me(
    user: dict = Depends(get_current_user),
    org_id: str = Depends(get_current_org),
    db: Client = Depends(get_db),
):
    org = db.table("organizations").select("name").eq("id", org_id).single().execute()
    return UserOut(
        id=user["sub"],
        email=user.get("email"),
        org_id=org_id,
        org_name=org.data["name"],
    )
