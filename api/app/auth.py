import uuid

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from supabase import Client

from app.config import settings
from app.database import get_db

bearer = HTTPBearer(auto_error=False)


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    """Decode Supabase JWT and return the payload (contains sub, email, etc.)."""
    if creds is None:
        raise HTTPException(401, "Missing authorization header")
    try:
        payload = jwt.decode(
            creds.credentials,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except jwt.InvalidTokenError as e:
        raise HTTPException(401, f"Invalid token: {e}")
    return payload


def get_current_org(
    user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> str:
    """Return the org_id for the authenticated user. Creates org on first login."""
    user_id = user["sub"]

    membership = (
        db.table("org_members")
        .select("org_id")
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if membership.data:
        return membership.data["org_id"]

    # First login — auto-create personal org
    org_id = str(uuid.uuid4())
    email = user.get("email", "")
    org_name = (email.split("@")[0] if email else "My") + "'s org"

    db.table("organizations").insert({"id": org_id, "name": org_name}).execute()
    db.table("org_members").insert({
        "org_id": org_id,
        "user_id": user_id,
        "role": "owner",
    }).execute()

    return org_id
