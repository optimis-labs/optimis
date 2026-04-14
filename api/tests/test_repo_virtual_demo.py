from datetime import datetime, timezone

from app.routes import repos
from app.services.github_sync import resolve_default_branch


def test_build_virtual_demo_repo_exposes_built_in_demo_option():
    demo = repos.build_virtual_demo_repo("org-123")

    assert demo.github_full_name == "acme/backend"
    assert demo.github_default_branch == "main"
    assert demo.org_id == "org-123"
    assert demo.is_demo is True


def test_resolve_default_branch_prefers_github_default(monkeypatch):
    monkeypatch.setattr(
        "app.services.github_sync.fetch_repo_metadata",
        lambda repo_full_name, token=None: {
            "full_name": repo_full_name,
            "default_branch": "master",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    assert resolve_default_branch("optimis-labs/acme-demo", "main") == "master"
