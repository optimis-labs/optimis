import base64
import json
from types import SimpleNamespace

import pytest
from fastapi.security import HTTPAuthorizationCredentials

from app.auth import get_current_user


class FakeAuthClient:
    def __init__(self, user):
        self.user = user
        self.calls = []

    def get_user(self, jwt: str | None = None):
        self.calls.append(jwt)
        return SimpleNamespace(user=self.user)


class FakeDB:
    def __init__(self, user):
        self.auth = FakeAuthClient(user)


@pytest.fixture
def rs256_token() -> str:
    def encode_part(data: dict[str, str]) -> str:
        return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

    return ".".join(
        [
            encode_part({"alg": "RS256", "typ": "JWT"}),
            encode_part({"sub": "user-123", "email": "carl@example.com"}),
            "sig",
        ]
    )


def test_get_current_user_accepts_asymmetric_supabase_tokens(rs256_token: str):
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=rs256_token)
    db = FakeDB(SimpleNamespace(id="user-123", email="carl@example.com"))

    payload = get_current_user(creds, db)

    assert payload == {"sub": "user-123", "email": "carl@example.com"}
    assert db.auth.calls == [rs256_token]
