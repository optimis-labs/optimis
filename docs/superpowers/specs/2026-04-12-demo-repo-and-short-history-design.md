# Demo Repo And Short-History Reliability Design

## Date
2026-04-12

## Goal
Make Optimis reliable for demos and early real-repo use by introducing a virtual built-in demo repo (`acme/backend`), fixing repo switching/sync behavior across multiple repos, and removing any practical requirement for long history windows such as 90 days.

## Product Outcome
- Every account sees `acme/backend` as a built-in demo repo option even before connecting a real repo.
- Users can switch between demo and real repos without sync state breaking.
- Real repos should work with short history windows, with 7 days as the minimum viable operating window.
- Re-sync should tolerate wrong configured branches by falling back to the actual GitHub default branch.
- `optimis-labs/acme-demo` should sync successfully even if it has short history or a non-`main` default branch.

## Non-Goals
- Perfect GitHub commit-to-PR attribution.
- Full GitHub App installation and webhook support.
- Accurate cost attribution for real repos.
- Multi-branch or historical backfill beyond the minimum needed for MVP usability.

## Recommended Architecture

### 1. Virtual demo repo
`acme/backend` should be treated as a special built-in repo option, not a normal connected repo record that must exist in the database for every org. It should always appear in repo selection surfaces so every account has a stable known-good demo path.

When selected:
- the app should load demo commit/PR/cost/service data
- the repo should behave like any other project in the dashboard
- the user should not need to manually connect it first

### 2. Repo-first bootstrap model
Repo selection becomes the only dashboard bootstrap path. The old `Load Demo Data` endpoint/path should no longer be required for normal product use. The app should guide users toward either:
- selecting the built-in demo repo, or
- connecting a real repo

### 3. Short-history support
Optimis should work with whatever recent history a repo has, down to a minimum of around 7 days. The UI should not depend on 90 days of repo activity or PR history to render meaningful output.

This means:
- cost charts can still use synthetic 30-day demo data per repo
- commit history can show the latest available GitHub commits
- PR history can be empty without causing sync or dashboard failure

## Backend Design

### Repo listing
The repo list response should include:
- real connected repos from `connected_repos`
- one synthetic repo entry for `acme/backend`

The synthetic entry should be clearly distinguishable in code, but it can share the same response shape as normal repos for frontend simplicity.

### Sync behavior
Repo sync should follow this flow:

1. Accept repo name and configured branch.
2. Attempt GitHub fetch with that branch.
3. If the commit fetch returns `404`, fetch GitHub repo metadata and read the real `default_branch`.
4. Retry commit sync with the actual default branch.
5. Update the stored connected repo row with the corrected branch if needed.
6. Continue even if PR history is empty.
7. Ensure repo-scoped heuristic services/costs are present.

### Demo repo handling
For `acme/backend`:
- do not require GitHub connectivity
- load stable demo data path immediately
- allow it to be selected even if no real repos exist

### History window
The sync layer should:
- request a bounded recent window of commits and PRs
- not fail when there are fewer than 50 commits or fewer than 7 days of activity
- not treat empty PR results as an error condition

## Frontend Design

### Repo selector
The sidebar selector and repos page should both show:
- the virtual demo repo `acme/backend`
- any real connected repos

The active repo must be switchable from:
- the sidebar selector
- an explicit row action on the repos page

### Empty states
The dashboard empty state should guide users to:
- use the built-in demo repo, or
- connect a real repo

The product should no longer depend on a separate “load demo data” CTA.

### Re-sync UX
Syncing one repo should not leave the app stuck on another repo or throw confusing state errors. The selected repo should remain stable across sync and disconnect actions unless the active repo is removed.

## Error Handling

- Wrong branch should trigger automatic GitHub default-branch fallback.
- Empty PR history should show a valid empty PR state, not a sync failure.
- Demo repo should never fail because of GitHub connectivity.
- Disconnecting a repo should not cause frontend JSON parse errors on `204 No Content`.

## Testing Strategy

### Backend
- Verify repo list includes synthetic `acme/backend`.
- Verify branch fallback updates a repo from an invalid configured branch to GitHub’s real default branch.
- Verify sync succeeds for repos with sparse recent history.
- Verify empty PR results do not fail sync.

### Frontend
- Verify the selector always includes `acme/backend`.
- Verify switching repos from the repos page updates active repo state.
- Verify disconnecting a repo updates selection cleanly.
- Verify dashboard empty states route users to repo-first flows instead of legacy demo load.

### Product verification
- Fresh account: `acme/backend` is visible immediately.
- Fresh account: selecting demo repo shows stable analysis.
- Real repo with `main` branch syncs cleanly.
- Real repo with non-`main` default branch syncs cleanly after fallback.
- Sparse repo history still renders commits and costs without failure.

## Recommendation
Make `acme/backend` a permanent virtual demo project, keep repo connect as the only bootstrap path, and make GitHub sync tolerant of short history and wrong configured branches. This gives Optimis a reliable demo mode and a less brittle real-repo path without changing the core repo-scoped dashboard model.
