import uuid

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from supabase import Client, create_client

from app.config import settings
from app.database import get_db

bearer = HTTPBearer(auto_error=False)


def get_github_token(request: Request) -> str | None:
    """Extract user's GitHub OAuth token from X-GitHub-Token header, fall back to server token."""
    token = request.headers.get("X-GitHub-Token")
    return token or settings.github_token or None


def _get_auth_user(token: str, db: Client | object):
    if isinstance(db, Client):
        auth_client = create_client(settings.supabase_url, settings.supabase_service_key)
        return auth_client.auth.get_user(jwt=token)
    return db.auth.get_user(jwt=token)


def _normalize_supabase_user(user: object) -> dict:
    if isinstance(user, dict):
        return {"sub": user["id"], "email": user.get("email")}
    return {
        "sub": getattr(user, "id"),
        "email": getattr(user, "email", None),
    }


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Client = Depends(get_db),
) -> dict:
    """Decode Supabase JWT and return the payload (contains sub, email, etc.)."""
    if creds is None:
        raise HTTPException(401, "Missing authorization header")

    token = creds.credentials

    try:
        alg = jwt.get_unverified_header(token).get("alg")
    except jwt.InvalidTokenError as e:
        raise HTTPException(401, f"Invalid token: {e}")

    if alg != "HS256":
        try:
            user_response = _get_auth_user(token, db)
            if user_response is None or user_response.user is None:
                raise HTTPException(401, "Invalid token: user lookup failed")
            return _normalize_supabase_user(user_response.user)
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(401, f"Invalid token: {e}")

    try:
        payload = jwt.decode(
            token,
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
    membership_data = membership.data if membership else None
    if membership_data:
        return membership_data["org_id"]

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
