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


def test_build_repo_demo_payload_uses_repo_specific_paths_for_optimis():
    payload = demo_data.build_repo_demo_payload("org-123", "optimis-labs/optimis")
    repo_paths_by_name = {
        service["name"]: service["repo_paths"]
        for service in payload["services"]
    }

    assert repo_paths_by_name == {
        "Optimis Auth": ["web/app/auth/", "web/lib/supabase/"],
        "Optimis API": ["api/app/routes/", "api/app/schemas/"],
        "Optimis Worker": ["api/app/services/", "api/seed/"],
        "Optimis Web": ["web/app/(dashboard)/", "web/components/"],
    }


class _FakeResponse:
    def __init__(self, data):
        self.data = data


class _FakeQuery:
    def __init__(self, db, table_name: str):
        self.db = db
        self.table_name = table_name
        self.action = "select"

    def select(self, *_args, **_kwargs):
        self.action = "select"
        return self

    def delete(self, *_args, **_kwargs):
        self.action = "delete"
        return self

    def insert(self, *_args, **_kwargs):
        self.action = "insert"
        return self

    def upsert(self, *_args, **_kwargs):
        self.action = "upsert"
        return self

    def update(self, *_args, **_kwargs):
        self.action = "update"
        return self

    def eq(self, *_args, **_kwargs):
        return self

    def in_(self, *_args, **_kwargs):
        return self

    def gte(self, *_args, **_kwargs):
        return self

    def execute(self):
        self.db.operations.append((self.table_name, self.action))
        if self.table_name == "services" and self.action == "select":
            return _FakeResponse(self.db.existing_services)
        if self.table_name == "cost_records" and self.action == "select":
            return _FakeResponse([])
        return _FakeResponse([])


class _FakeDB:
    def __init__(self, existing_services):
        self.existing_services = existing_services
        self.operations = []

    def table(self, table_name: str):
        return _FakeQuery(self, table_name)


def test_ensure_repo_analysis_deletes_repo_service_changes_before_commits_even_without_matching_services():
    db = _FakeDB(existing_services=[])

    demo_data.ensure_repo_analysis(db, "org-123", "facebook/react")

    assert db.operations.index(("service_changes", "delete")) < db.operations.index(("commits", "delete"))
