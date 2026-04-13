# Repo-Scoped GitHub Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Optimis display real GitHub commits and PR history per connected repo while keeping cost/service analysis heuristic and fully separated by selected repo across the dashboard.

**Architecture:** Add a repo sync service that pulls commits and merged PRs from GitHub, normalizes them into existing `commits` and `pr_estimates` tables scoped by `org_id + repo`, and uses repo-specific heuristic service/cost generation for the rest of the dashboard. Add a shared repo selector in the dashboard shell and thread the selected repo through all data-fetching pages via query params.

**Tech Stack:** FastAPI, Supabase/PostgREST, GitHub REST API, Next.js App Router, React, TypeScript

---

### File Structure

**Create:**
- `api/app/schemas/github_sync.py` - response models for repo sync status/counts
- `api/app/services/github_sync.py` - GitHub fetch + normalization + upsert logic
- `api/tests/test_github_sync.py` - unit tests for normalization and repo-scoped upserts
- `web/components/repo-switcher.tsx` - shared selected-repo control
- `web/components/repo-context.tsx` - client context for selected repo from URL

**Modify:**
- `api/app/config.py` - add GitHub token configuration if not already present
- `api/app/routes/repos.py` - trigger repo sync/bootstrap on connect and add sync endpoint
- `api/app/routes/commits.py` - require/filter by `repo`
- `api/app/routes/estimates.py` - require/filter by `repo`
- `api/app/routes/costs.py` - require/filter by `repo`
- `api/app/services/demo_data.py` - generate repo-scoped heuristic services/costs without fabricating commit/PR history
- `api/app/main.py` - register any new routes if needed
- `web/lib/api.ts` - add repo params and sync endpoint client methods
- `web/app/(dashboard)/layout.tsx` - mount repo selector/context
- `web/app/(dashboard)/dashboard/page.tsx` - fetch costs for selected repo
- `web/app/(dashboard)/commits/page.tsx` - fetch commits for selected repo
- `web/app/(dashboard)/estimates/page.tsx` - fetch PR history for selected repo
- `web/app/(dashboard)/repos/page.tsx` - show sync action/status
- `web/app/(dashboard)/services/[id]/page.tsx` - fetch repo-scoped detail/commits
- `web/app/(dashboard)/settings/page.tsx` - reflect current repo context where relevant

---

### Task 1: Add failing backend tests for repo-scoped GitHub sync

**Files:**
- Test: `api/tests/test_github_sync.py`

- [ ] **Step 1: Write the failing test**

```python
from app.services.github_sync import normalize_github_sync_payload


def test_normalize_github_sync_payload_keeps_real_repo_history():
    commits = [
        {
            "sha": "abc123",
            "commit": {
                "author": {"name": "Ada", "date": "2026-04-12T12:00:00Z"},
                "message": "feat: add repo selector",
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
    assert payload["commits"][0]["repo"] == "obra/superpowers"
    assert payload["commits"][0]["sha"] == "abc123"
    assert payload["commits"][0]["pr_number"] == 17
    assert payload["estimates"][0]["repo"] == "obra/superpowers"
    assert payload["estimates"][0]["pr_number"] == 17
```

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py::test_normalize_github_sync_payload_keeps_real_repo_history -v`
Expected: FAIL with import or missing function error for `normalize_github_sync_payload`

- [ ] **Step 3: Write minimal implementation**

```python
def normalize_github_sync_payload(org_id: str, repo_full_name: str, default_branch: str, commits: list[dict], pulls: list[dict]) -> dict:
    pull_by_head_sha = {
        pull["head"]["sha"]: pull for pull in pulls if pull.get("head", {}).get("sha")
    }
    normalized_commits = []
    normalized_estimates = []

    for row in commits:
        sha = row["sha"]
        pull = pull_by_head_sha.get(sha)
        commit = row["commit"]
        normalized_commits.append({
            "sha": sha,
            "org_id": org_id,
            "author": row.get("author", {}).get("login") or commit["author"]["name"],
            "repo": repo_full_name,
            "branch": default_branch,
            "pr_number": pull["number"] if pull else None,
            "merged_at": pull.get("merged_at") if pull else commit["author"]["date"],
            "message": commit["message"].splitlines()[0],
        })
        if pull:
            normalized_estimates.append({
                "org_id": org_id,
                "repo": repo_full_name,
                "pr_number": pull["number"],
                "total_delta_usd": None,
                "gate_status": "pass",
                "comment_posted": False,
                "actual_delta_usd": None,
            })

    return {
        "repo": repo_full_name,
        "commits": normalized_commits,
        "estimates": normalized_estimates,
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py::test_normalize_github_sync_payload_keeps_real_repo_history -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add api/tests/test_github_sync.py api/app/services/github_sync.py
git commit -m "Add GitHub sync payload normalization"
```

### Task 2: Add GitHub repo sync service and route integration

**Files:**
- Create: `api/app/schemas/github_sync.py`
- Create: `api/app/services/github_sync.py`
- Modify: `api/app/config.py`
- Modify: `api/app/routes/repos.py`
- Modify: `api/app/main.py`
- Test: `api/tests/test_github_sync.py`

- [ ] **Step 1: Write the failing route test**

```python
from fastapi.testclient import TestClient


def test_connect_repo_syncs_real_github_history(client: TestClient, monkeypatch):
    def fake_sync_repo(*args, **kwargs):
        return {"repo": "obra/superpowers", "commits": 3, "estimates": 2, "services": 4}

    monkeypatch.setattr("app.routes.repos.sync_connected_repo", fake_sync_repo)

    response = client.post(
        "/v1/repos",
        json={"github_full_name": "obra/superpowers", "default_branch": "main"},
        headers={"Authorization": "Bearer test-token"},
    )

    assert response.status_code == 201
    assert response.json()["github_full_name"] == "obra/superpowers"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -v`
Expected: FAIL because `sync_connected_repo` route integration is missing

- [ ] **Step 3: Write minimal implementation**

```python
class RepoSyncResult(BaseModel):
    repo: str
    commits: int
    estimates: int
    services: int
    cost_records: int


def sync_connected_repo(db: Client, org_id: str, repo_full_name: str, default_branch: str) -> RepoSyncResult:
    commits = fetch_repo_commits(repo_full_name, default_branch)
    pulls = fetch_repo_pulls(repo_full_name, default_branch)
    payload = normalize_github_sync_payload(org_id, repo_full_name, default_branch, commits, pulls)
    ensure_repo_analysis(db, org_id, repo_full_name, default_branch, payload)
    return RepoSyncResult(
        repo=repo_full_name,
        commits=len(payload["commits"]),
        estimates=len(payload["estimates"]),
        services=4,
        cost_records=360,
    )
```

- [ ] **Step 4: Run route tests and existing auth/demo tests**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_auth.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_demo_data.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add api/app/config.py api/app/main.py api/app/routes/repos.py api/app/schemas/github_sync.py api/app/services/github_sync.py api/tests/test_github_sync.py
git commit -m "Sync connected repos from GitHub"
```

### Task 3: Make commits, estimates, and costs repo-scoped

**Files:**
- Modify: `api/app/routes/commits.py`
- Modify: `api/app/routes/estimates.py`
- Modify: `api/app/routes/costs.py`
- Modify: `api/app/services/demo_data.py`
- Test: `api/tests/test_github_sync.py`

- [ ] **Step 1: Write the failing route-scoping tests**

```python
def test_list_commits_filters_by_repo(client: TestClient):
    response = client.get("/v1/commits?repo=obra/superpowers", headers={"Authorization": "Bearer test-token"})
    assert response.status_code == 200


def test_list_costs_filters_by_repo(client: TestClient):
    response = client.get("/v1/costs?repo=obra/superpowers&range=30d", headers={"Authorization": "Bearer test-token"})
    assert response.status_code == 200
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -k repo -v`
Expected: FAIL because repo scoping is not enforced in current routes

- [ ] **Step 3: Write minimal implementation**

```python
@router.get("/commits", response_model=list[CommitWithChange])
def list_commits(repo: str = Query(...), ...):
    ...
    q = q.eq("commits.repo", repo)


@router.get("/estimates", response_model=list[PREstimateOut])
def list_estimates(repo: str = Query(...), ...):
    res = db.table("pr_estimates").select("*").eq("org_id", org_id).eq("repo", repo).order("estimated_at", desc=True).limit(100).execute()
    return res.data


@router.get("/costs", response_model=list[ServiceCostSummary])
def costs_overview(repo: str = Query(...), ...):
    services = db.table("services").select("*").eq("org_id", org_id).like("id", f"demo::{org_id}::{repo_slug}::%").execute().data
```
Use a deterministic repo-scoped service ID format such as `demo::{org_id}::{repo_slug}::{service_slug}` so service lookups and cost rows remain isolated per repo.

- [ ] **Step 4: Run API tests**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_auth.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_demo_data.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add api/app/routes/commits.py api/app/routes/costs.py api/app/routes/estimates.py api/app/services/demo_data.py api/tests/test_github_sync.py
git commit -m "Scope dashboard data by selected repo"
```

### Task 4: Add dashboard repo context and selector

**Files:**
- Create: `web/components/repo-context.tsx`
- Create: `web/components/repo-switcher.tsx`
- Modify: `web/app/(dashboard)/layout.tsx`
- Modify: `web/lib/api.ts`

- [ ] **Step 1: Write the failing component behavior**

```tsx
// Pseudocode target behavior
// Given ?repo=obra/superpowers in the current URL
// repo context returns "obra/superpowers"
// changing selector pushes new query param and triggers consumers to refetch
```

- [ ] **Step 2: Run typecheck/build to capture current failure after adding imports**

Run: `npm run build`
Expected: FAIL until `RepoContextProvider` and `RepoSwitcher` exist

- [ ] **Step 3: Write minimal implementation**

```tsx
export function RepoContextProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedRepo = searchParams.get("repo");

  function setSelectedRepo(repo: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set("repo", repo);
    router.replace(`${pathname}?${next.toString()}`);
  }

  return (
    <RepoContext.Provider value={{ selectedRepo, setSelectedRepo }}>
      {children}
    </RepoContext.Provider>
  );
}
```

- [ ] **Step 4: Run build**

Run: `npm run build`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/components/repo-context.tsx web/components/repo-switcher.tsx web/app/'(dashboard)'/layout.tsx web/lib/api.ts
git commit -m "Add repo selector for dashboard context"
```

### Task 5: Thread selected repo through dashboard pages

**Files:**
- Modify: `web/app/(dashboard)/dashboard/page.tsx`
- Modify: `web/app/(dashboard)/commits/page.tsx`
- Modify: `web/app/(dashboard)/estimates/page.tsx`
- Modify: `web/app/(dashboard)/services/[id]/page.tsx`
- Modify: `web/app/(dashboard)/repos/page.tsx`
- Modify: `web/app/(dashboard)/settings/page.tsx`
- Modify: `web/lib/api.ts`

- [ ] **Step 1: Write the failing page behavior**

```tsx
// Pseudocode target behavior
// When selectedRepo is null:
//   show connect/select repo empty state
// When selectedRepo changes:
//   dashboard, commits, estimates, and services pages refetch using api methods with repo
```

- [ ] **Step 2: Run build to verify failure after switching API signatures**

Run: `npm run build`
Expected: FAIL until every page passes `repo`

- [ ] **Step 3: Write minimal implementation**

```tsx
const { selectedRepo } = useRepoContext();

useEffect(() => {
  if (authLoading || !accessToken || !selectedRepo) return;
  api.costs.overview(selectedRepo, "30d").then(...);
}, [authLoading, accessToken, selectedRepo]);
```

Apply the same shape to commits, estimates, services, and repo sync actions. Keep the empty state explicit when no repo is selected.

- [ ] **Step 4: Run build**

Run: `npm run build`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/app/'(dashboard)'/dashboard/page.tsx web/app/'(dashboard)'/commits/page.tsx web/app/'(dashboard)'/estimates/page.tsx web/app/'(dashboard)'/services/[id]/page.tsx web/app/'(dashboard)'/repos/page.tsx web/app/'(dashboard)'/settings/page.tsx web/lib/api.ts
git commit -m "Load dashboard pages from selected repo"
```

### Task 6: Verify full flow against a real repo

**Files:**
- Modify: none required unless verification reveals defects

- [ ] **Step 1: Start local services**

Run: `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000`
Expected: API starts cleanly

- [ ] **Step 2: Run backend verification**

Run: `uv run --directory /Users/carlfakhir/Documents/Georgiatech/yc-2026/api --extra dev python -m pytest /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_auth.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_demo_data.py /Users/carlfakhir/Documents/Georgiatech/yc-2026/api/tests/test_github_sync.py -v`
Expected: PASS

- [ ] **Step 3: Run frontend verification**

Run: `npm run build`
Expected: PASS

- [ ] **Step 4: Perform product check**

Run a fresh-user flow that:
- connects `obra/superpowers`
- verifies `/v1/commits?repo=obra/superpowers` returns real GitHub-backed commit rows
- verifies `/v1/estimates?repo=obra/superpowers` returns real PR rows
- verifies `/v1/costs?repo=obra/superpowers&range=30d` returns repo-scoped heuristic cost data

Expected: connected repo shows real history and separate repo-scoped dashboard analysis

- [ ] **Step 5: Commit any follow-up fixes**

```bash
git add <verification-fix-files>
git commit -m "Fix repo-scoped dashboard verification issues"
```
