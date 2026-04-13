# Demo Repo And Short-History Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a virtual built-in demo repo, make GitHub sync recover from wrong branches, and ensure repo-scoped Optimis flows still work for repos with sparse recent history.

**Architecture:** Extend the repos API to return a synthetic `acme/backend` entry alongside real connected repos, and teach the GitHub sync service to fall back to GitHub’s reported `default_branch` when a configured branch 404s. Keep repo connect as the only bootstrap path, while letting the virtual demo repo load stable demo data without requiring a stored repo row.

**Tech Stack:** FastAPI, Supabase/PostgREST, GitHub REST API, Next.js App Router, React, TypeScript

---

### File Structure

**Create:**
- `api/tests/test_repo_virtual_demo.py` - backend tests for virtual demo repo and branch fallback

**Modify:**
- `api/app/schemas/repo.py` - allow virtual repo metadata in repo responses
- `api/app/routes/repos.py` - return synthetic demo repo and support syncing/using it safely
- `api/app/services/github_sync.py` - branch fallback via GitHub repo metadata
- `api/app/services/demo_data.py` - support demo repo analysis without legacy dashboard bootstrap
- `web/lib/api.ts` - allow virtual repo rows and demo repo handling in clients
- `web/components/repo-switcher.tsx` - always include/select the virtual demo repo
- `web/app/(dashboard)/repos/page.tsx` - show/use/sync virtual demo repo cleanly
- `web/app/(dashboard)/dashboard/page.tsx` - better empty-state behavior for demo-first flow

---

### Task 1: Add failing backend tests for virtual demo repo and branch fallback

**Files:**
- Create: `api/tests/test_repo_virtual_demo.py`

- [ ] **Step 1: Write the failing tests**

```python
from app.services.github_sync import resolve_default_branch
from app.routes import repos


def test_resolve_default_branch_prefers_github_default_when_branch_is_wrong(monkeypatch):
    def fake_fetch_repo_metadata(repo_full_name: str):
        return {"default_branch": "master"}

    monkeypatch.setattr("app.services.github_sync.fetch_repo_metadata", fake_fetch_repo_metadata)

    assert resolve_default_branch("optimis-labs/acme-demo", "main") == "master"


def test_virtual_demo_repo_is_included_in_repo_list():
    demo = repos.build_virtual_demo_repo("org-123")

    assert demo.github_full_name == "acme/backend"
    assert demo.github_default_branch == "main"
    assert demo.is_demo is True
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_repo_virtual_demo.py -v`
Expected: FAIL with missing imports/functions for `resolve_default_branch` and `build_virtual_demo_repo`

- [ ] **Step 3: Write minimal implementation**

```python
def fetch_repo_metadata(repo_full_name: str) -> dict[str, Any]:
    response = httpx.get(
        f"https://api.github.com/repos/{repo_full_name}",
        headers=_github_headers(),
        timeout=20.0,
    )
    response.raise_for_status()
    return response.json()


def resolve_default_branch(repo_full_name: str, configured_branch: str) -> str:
    metadata = fetch_repo_metadata(repo_full_name)
    return metadata.get("default_branch") or configured_branch


def build_virtual_demo_repo(org_id: str) -> ConnectedRepoOut:
    return ConnectedRepoOut(
        id=0,
        org_id=org_id,
        github_full_name="acme/backend",
        github_default_branch="main",
        connected_at=datetime.now(timezone.utc).isoformat(),
        is_demo=True,
    )
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_repo_virtual_demo.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add api/tests/test_repo_virtual_demo.py api/app/routes/repos.py api/app/services/github_sync.py api/app/schemas/repo.py
git commit -m "Add virtual demo repo and branch fallback primitives"
```

### Task 2: Return virtual demo repo and make sync branch-tolerant

**Files:**
- Modify: `api/app/schemas/repo.py`
- Modify: `api/app/routes/repos.py`
- Modify: `api/app/services/github_sync.py`
- Modify: `api/app/services/demo_data.py`
- Test: `api/tests/test_repo_virtual_demo.py`
- Test: `api/tests/test_github_sync.py`

- [ ] **Step 1: Write the failing behavior tests**

```python
def test_repo_list_includes_virtual_demo_repo(client):
    response = client.get("/v1/repos", headers={"Authorization": "Bearer test-token"})
    assert response.status_code == 200
    assert any(repo["github_full_name"] == "acme/backend" for repo in response.json())


def test_sync_connected_repo_falls_back_to_github_default_branch(monkeypatch):
    calls = []

    def fake_fetch_repo_commits(repo_full_name: str, branch: str, limit: int = 50):
        calls.append(branch)
        if branch == "main":
            raise httpx.HTTPStatusError("404", request=None, response=type("R", (), {"status_code": 404})())
        return []

    monkeypatch.setattr("app.services.github_sync.fetch_repo_commits", fake_fetch_repo_commits)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_repo_virtual_demo.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -v`
Expected: FAIL because repo list is real-only and sync does not retry on branch 404

- [ ] **Step 3: Write minimal implementation**

```python
class ConnectedRepoOut(BaseModel):
    id: int
    org_id: str
    github_full_name: str
    github_default_branch: str | None
    connected_at: str
    is_demo: bool = False


def list_repos(...):
    real_repos = [...]
    return [build_virtual_demo_repo(org_id), *real_repos]


def sync_connected_repo(...):
    try:
        commits = fetch_repo_commits(repo_full_name, default_branch)
    except httpx.HTTPStatusError as exc:
        if exc.response is not None and exc.response.status_code == 404:
            default_branch = resolve_default_branch(repo_full_name, default_branch)
            commits = fetch_repo_commits(repo_full_name, default_branch)
            db.table("connected_repos").update({"github_default_branch": default_branch}).eq("org_id", org_id).eq("github_full_name", repo_full_name).execute()
        else:
            raise
```

Also make the virtual `acme/backend` sync path short-circuit to demo analysis generation instead of GitHub requests.

- [ ] **Step 4: Run backend verification**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_auth.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_demo_data.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_repo_virtual_demo.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add api/app/schemas/repo.py api/app/routes/repos.py api/app/services/github_sync.py api/app/services/demo_data.py api/tests/test_repo_virtual_demo.py api/tests/test_github_sync.py
git commit -m "Add virtual demo repo and sync branch fallback"
```

### Task 3: Surface the virtual demo repo in the frontend and keep switching stable

**Files:**
- Modify: `web/lib/api.ts`
- Modify: `web/components/repo-switcher.tsx`
- Modify: `web/app/(dashboard)/repos/page.tsx`
- Modify: `web/app/(dashboard)/dashboard/page.tsx`

- [ ] **Step 1: Write the failing behavior target**

```tsx
// Pseudocode target behavior
// repo selector always includes acme/backend
// repos page shows a row for acme/backend even on fresh accounts
// selecting acme/backend sets ?repo=acme/backend
// syncing the demo repo does not error
```

- [ ] **Step 2: Run build after introducing the new type shape**

Run: `npm run build`
Expected: FAIL until repo response consumers understand `is_demo`

- [ ] **Step 3: Write minimal implementation**

```tsx
export interface ConnectedRepo {
  id: number;
  org_id: string;
  github_full_name: string;
  github_default_branch: string | null;
  connected_at: string;
  is_demo?: boolean;
}

// repo-switcher.tsx
if (!selectedRepo && nextRepos.length > 0) {
  next.set("repo", "acme/backend");
}

// repos page
// disable trash on is_demo rows
// label demo row clearly
// allow Use and Sync on demo row
```

- [ ] **Step 4: Run build to verify it passes**

Run: `npm run build`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/lib/api.ts web/components/repo-switcher.tsx web/app/'(dashboard)'/repos/page.tsx web/app/'(dashboard)'/dashboard/page.tsx
git commit -m "Expose virtual demo repo in the UI"
```

### Task 4: Verify short-history and demo-first behavior, then push

**Files:**
- Modify: none unless verification reveals issues

- [ ] **Step 1: Run backend tests**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_auth.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_demo_data.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_repo_virtual_demo.py -v`
Expected: PASS

- [ ] **Step 2: Run frontend verification**

Run: `npm run build`
Expected: PASS

- [ ] **Step 3: Product checks**

Verify:
- fresh account sees `acme/backend` in repo selection immediately
- selecting/syncing `acme/backend` gives a working demo project
- syncing `optimis-labs/acme-demo` with a wrong stored branch recovers by updating to GitHub’s real default branch
- sparse history does not block repo use

- [ ] **Step 4: Push and sync branches**

```bash
git push origin main
git push bsinek main
```

- [ ] **Step 5: Commit any verification fixes**

```bash
git add <verification-fix-files>
git commit -m "Fix demo repo and short-history verification issues"
```
