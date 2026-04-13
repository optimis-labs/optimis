from app.services import demo_data


def test_build_repo_demo_payload_uses_connected_repo_name():
    payload = demo_data.build_repo_demo_payload("org-123", "obra/superpowers")

    assert payload["repo"] == "obra/superpowers"
    assert payload["connected_repo"]["github_full_name"] == "obra/superpowers"
    assert len(payload["services"]) == 4
    assert all(row["repo"] == "obra/superpowers" for row in payload["commits"])
    assert all(row["repo"] == "obra/superpowers" for row in payload["estimates"])
    assert {service["name"] for service in payload["services"]} == {
        "Superpowers Auth",
        "Superpowers API",
        "Superpowers Worker",
        "Superpowers Web",
    }
