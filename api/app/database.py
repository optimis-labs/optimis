from sqlalchemy.orm import DeclarativeBase
from supabase import Client, create_client

from app.config import settings

# DeclarativeBase kept for Alembic model definitions — not used at runtime.
class Base(DeclarativeBase):
    pass


_client: Client | None = None


def get_db() -> Client:
    global _client
    if _client is None:
        _client = create_client(settings.supabase_url, settings.supabase_service_key)
    return _client
