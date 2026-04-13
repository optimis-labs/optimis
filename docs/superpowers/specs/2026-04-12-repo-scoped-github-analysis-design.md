# Repo-Scoped GitHub Analysis Design

## Date
2026-04-12

## Goal
Make Optimis feel project-native by separating each connected repository into its own dashboard context. Commits and pull request history must come from real GitHub data. Cost and service attribution may remain heuristic for MVP, but it must be scoped per connected repo so switching repos changes the rest of the dashboard consistently.

## Product Outcome
- A user connects one or more GitHub repos.
- The app shows a repo selector that acts as the active project switcher.
- Selecting a repo updates the dashboard, commits page, PR estimates page, services view, and repo settings context.
- Commit history and PR history are fetched from GitHub for the selected repo and stored in Optimis.
- Cost summaries and service attribution remain heuristic for MVP, but are generated and stored separately per repo.

## Non-Goals
- Accurate cloud cost attribution.
- Full GitHub App installation flow or webhook processing.
- Multi-branch analysis beyond the configured default branch.
- Real-time sync on every GitHub event.

## Recommended Architecture

### 1. Repo as the primary dashboard context
The selected repo becomes the active project context for the UI. All analysis pages read a shared selected-repo value and query repo-scoped API endpoints. This avoids the current mismatch where dashboard costs can imply one project while commit history implies another.

### 2. Real GitHub-derived history, heuristic analysis overlay
Commits and PRs should come from GitHub, not the synthetic demo dataset. The heuristic layer remains only for service mapping, cost summaries, and estimated deltas where real attribution does not exist yet. This preserves demo quality while making the most credibility-sensitive data correct.

### 3. Per-repo persisted analysis
Connected repos should each own their own derived analysis rows. Switching repos should not mutate or overwrite another repo's synthetic data. The model should support reconnecting or re-syncing a single repo without affecting the rest of the org.

## Backend Design

### Data model direction
The current org-scoped demo model needs to become repo-scoped for dashboard data:

- `connected_repos` remains the source of truth for available repos.
- GitHub-sourced commit rows should be stored per `org_id + repo`.
- GitHub-sourced PR estimate/history rows should be stored per `org_id + repo`.
- Synthetic services and cost records should be generated per `org_id + repo`, not just per org.
- The selected repo does not need persistent server state for MVP if the frontend keeps it in the URL.

### Repo sync flow
On repo connect or explicit sync:

1. Validate repo connection request.
2. Ensure the repo row exists in `connected_repos`.
3. Fetch the latest commits from GitHub for the repo default branch.
4. Fetch pull requests associated with those commits, or fetch recent merged PRs directly if the GitHub integration path is simpler.
5. Upsert repo-scoped commit and PR records in the database.
6. If repo-scoped services and costs do not exist yet, generate a heuristic repo-specific analysis dataset.
7. Return a payload indicating repo sync completion and counts for commits, PRs, services, and cost summaries.

### API surface changes
Add or update endpoints so the frontend can operate in a repo-scoped way:

- `GET /v1/repos`
  Returns connected repos for selector options.
- `POST /v1/repos`
  Connects repo and triggers initial sync/bootstrap for that repo.
- `POST /v1/repos/sync` or `POST /v1/repos/{id}/sync`
  Refreshes GitHub commit/PR history and backfills heuristic analysis if needed.
- `GET /v1/commits?repo=owner/name`
  Returns GitHub-derived commits for selected repo.
- `GET /v1/estimates?repo=owner/name`
  Returns PR history for selected repo.
- `GET /v1/costs?repo=owner/name&range=30d`
  Returns heuristic cost summaries for selected repo.
- `GET /v1/costs/{service_id}?repo=owner/name&range=30d`
  Returns repo-scoped service detail.

If route names must stay stable, the repo parameter can be added to the existing endpoints instead of creating new ones.

### GitHub integration strategy
For MVP, direct GitHub REST API fetches are sufficient. The key requirement is correctness of displayed commits and PRs, not exhaustive coverage.

Recommended minimal data set:
- Recent commits on default branch.
- Recent merged pull requests for that repo.
- Commit SHA, author, commit message, commit date, PR number, PR title, merged timestamp, branch, repo name.

Recommended sync behavior:
- Initial sync fetches a bounded recent window, such as the latest 50 commits and 25 merged PRs.
- Re-sync upserts by SHA and PR number.
- Missing PR linkage is acceptable if the commit is real and clearly labeled.

## Heuristic Attribution Design

### Repo-specific synthetic layer
Services and cost summaries should be generated per repo using repo-name-derived labels and deterministic seeded data. This keeps the dashboard full while preserving separation between projects.

Examples:
- `obra/superpowers` => `Superpowers Auth`, `Superpowers API`, `Superpowers Worker`, `Superpowers Web`
- `vercel/next.js` => `Next Auth`, `Next API`, `Next Worker`, `Next Web`

The heuristic layer must not fabricate commits or PRs anymore. It only fabricates:
- service names
- cost history
- service-level cost summaries
- estimated deltas or attribution labels attached to real commits/PRs where needed

### Service mapping
For MVP, service mapping can be deterministic and repo-local:
- Generate four synthetic services per repo.
- Assign real commits and PRs to a heuristic service bucket by filename patterns if available.
- If file-level mapping is unavailable, distribute commits across the synthetic services using deterministic fallback rules.

## Frontend Design

### Global repo selector
Add a repo switcher in the dashboard shell so all dashboard pages share the same selected repo. The selector should:
- default to the first connected repo
- persist selected repo in the URL query string for shareable state
- show a clear empty state when no repos are connected

### Page behavior
All dashboard pages should read the selected repo:

- Dashboard overview:
  load cost summaries for selected repo
- Commits page:
  load real GitHub commits for selected repo
- Estimates page:
  load real PR history for selected repo
- Services page:
  show repo-scoped synthetic services and service detail
- Repos page:
  manage connection and sync status
- Settings page:
  reflect currently selected repo where relevant

### Empty states
There are two distinct empty states:

1. No repos connected
Show connect-repo onboarding.

2. Repo connected but not synced yet
Show repo-aware sync/bootstrap CTA and status.

## Error Handling

- If GitHub fetch fails on repo connect, keep the repo connected but surface sync failure clearly.
- If cost/service bootstrap fails but GitHub sync succeeds, commits and PRs should still render.
- If no PRs are found, show real commits and an empty PR state rather than synthetic PR data.
- If GitHub rate limits are hit, return a retryable status and keep existing stored data.

## Testing Strategy

### Backend
- Unit tests for repo-scoped payload generation.
- Unit tests for GitHub response normalization into commit/PR records.
- Route tests for `repo` query parameter scoping.
- Route tests for first-repo bootstrap and multi-repo separation.

### Frontend
- Verify repo selector updates URL and reloads page data.
- Verify commits/estimates pages refetch when repo changes.
- Verify dashboard cards change when repo changes.
- Verify empty states for no repo and unsynced repo.

### Product verification
- Connect repo A and repo B into the same org.
- Confirm dashboard, commits, estimates, and services differ by selected repo.
- Confirm commit and PR rows shown in UI match GitHub for the selected repo.

## MVP Sequence

### Phase 1
Ingest real GitHub commits and PR history for connected repos.

### Phase 2
Add global repo selector and repo query plumbing across dashboard pages.

### Phase 3
Generate and store heuristic repo-scoped cost/services data per connected repo.

### Phase 4
Polish sync states, empty states, and partial-failure handling.

## Risks and Tradeoffs

- GitHub data correctness improves trust, but adds an external dependency and sync failure mode.
- Repo-scoped synthetic costs increase storage duplication, but the mental model is far cleaner for demos.
- Using URL-based repo selection keeps MVP simple, but true multi-tab persistence can be added later if needed.
- PR-to-commit attribution may be incomplete for some repos; this is acceptable if the UI prefers correctness over fake completeness.

## Recommendation
Implement repo-scoped dashboard context immediately. Keep fabricated cost analysis for MVP, but stop fabricating commit and PR history. The selected repo should drive the entire dashboard so the product feels coherent and project-specific from the first click.
