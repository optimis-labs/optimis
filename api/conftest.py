import pytest
from app.config import settings


@pytest.fixture(autouse=True)
def _patch_api_key(monkeypatch):
    """Ensure tests always use the known dev key regardless of .env."""
    monkeypatch.setattr(settings, "api_key", "dev-secret-key")
