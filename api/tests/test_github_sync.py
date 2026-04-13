from app.services.github_sync import normalize_github_sync_payload


def test_normalize_github_sync_payload_keeps_real_repo_history():
    commits = [
        {
            "sha": "abc123",
            "commit": {
                "author": {"name": "Ada", "date": "2026-04-12T12:00:00Z"},
                "message": "feat: add repo selector\n\nLonger body",
            },
            "author": {"login": "ada"},
        }
    ]
    pulls = [
        {
            "number": 17,
            "title": "Add repo selector",
            "merged_at": "2026-04-12T13:00:00Z",
            "user": {"login": "ada"},
            "head": {"ref": "feature/repo-switcher", "sha": "abc123"},
            "base": {"ref": "main"},
        }
    ]

    payload = normalize_github_sync_payload(
        org_id="org-1",
        repo_full_name="obra/superpowers",
        default_branch="main",
        commits=commits,
        pulls=pulls,
    )

    assert payload["repo"] == "obra/superpowers"
    assert payload["commits"][0]["org_id"] == "org-1"
    assert payload["commits"][0]["repo"] == "obra/superpowers"
    assert payload["commits"][0]["sha"] == "abc123"
    assert payload["commits"][0]["pr_number"] == 17
    assert payload["commits"][0]["branch"] == "main"
    assert payload["commits"][0]["message"] == "feat: add repo selector"
    assert payload["estimates"][0]["org_id"] == "org-1"
    assert payload["estimates"][0]["repo"] == "obra/superpowers"
    assert payload["estimates"][0]["pr_number"] == 17
