# Setting up the Optimis VS Code extension

You're reading this because you cloned the repo and want to try the VS Code extension on your machine. The `.vsix` ships in the repo, and the workspace's `.vscode/` folder has the extension wiring. The extension itself talks to the local Optimis API; the API is what needs Supabase credentials.

Total setup time: ~10 minutes if you already have a Supabase project, ~25 minutes if you don't.

---

## 0. Prerequisites

- VS Code 1.85+
- Python 3.12+
- Node.js 20+
- A Supabase project (free tier is fine — https://supabase.com)

## 1. Install the extension in VS Code

When you open this repo in VS Code, it will prompt you to install recommended extensions — click **Install**.

If it doesn't prompt (or you dismissed it):

1. `Cmd+Shift+P` → **Extensions: Install from VSIX...**
2. Select `extension/optimis-vscode-0.1.0.vsix`
3. Reload the window.

Verify: `Cmd+Shift+X`, search "Optimis" — should show "Optimis" by optimis-labs as installed.

## 2. Configure Supabase + API env

```bash
cd api
cp .env.example .env
```

Open `api/.env` and fill in:

| Var | Where to get it |
|---|---|
| `SUPABASE_URL` | Supabase dashboard → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_KEY` | Same page → Project API keys → `service_role` secret |
| `DATABASE_URL_DIRECT` | Project Settings → Database → Connection string (URI) |
| `API_KEY` | Leave as `dev-secret-key` — this matches the workspace settings |

## 3. One-shot bootstrap (from VS Code)

Open the command palette: `Cmd+Shift+P` → **Tasks: Run Task** → pick each in order:

1. **api: install deps** — creates `api/.venv` and installs dependencies
2. **api: run migrations** — applies Alembic migrations to your Supabase Postgres
3. **api: seed demo data** — loads Acme Corp demo (4 services, 90 days of cost history)
4. **api: start** — launches the FastAPI server on port 8000 (keeps running)

If you prefer the terminal:

```bash
cd api
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
.venv/bin/alembic upgrade head
.venv/bin/python -m seed.seed
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Health check: `curl http://localhost:8000/health` → `{"status":"ok"}`.

Preview endpoint check:

```bash
curl -s -X POST http://localhost:8000/v1/estimate/preview \
  -H "Authorization: Bearer dev-secret-key" \
  -H "Content-Type: application/json" \
  -d '{"repo":"optimis-labs/optimis","changed_files":[{"path":"api/app/routes/repos.py","change_type":"application"}],"threshold_pct":10.0}'
```

Expect a JSON response with `total_delta_usd`, `services[]`, `gate_status`, `estimated_at`.

## 4. Exercise the extension

Workspace settings (`.vscode/settings.json`) are already configured with:

```json
{
  "optimis.apiUrl": "http://localhost:8000",
  "optimis.apiKey": "dev-secret-key",
  "optimis.repo": "optimis-labs/optimis",
  "optimis.baseBranch": "main"
}
```

No user-level config required. If you want to re-enter settings from inside the extension, use:

- **Optimis: Set Up Extension** — guided prompts for API URL, API key, repo, and base branch
- **Optimis: Test Connection** — verifies the configured API with `GET /health`

Steps:

1. Reload VS Code if you haven't since installing the extension.
2. If the status bar shows `Optimis: set up`, click it and walk through the prompts.
3. Open the Output panel: `Cmd+Shift+U` → select **Optimis** from the dropdown. Keep this visible.
4. Create a feature branch: `git checkout -b test-optimis`.
5. For the `optimis-labs/optimis` workspace, the demo repo paths now map to real folders in this repo. Create or edit a file that matches one of them — e.g.:

   ```bash
   mkdir -p api/app/routes
   echo "# extension smoke test" >> api/app/routes/repos.py
   ```

6. Open that file in VS Code, make any edit, save (`Cmd+S`).
7. Within ~1 second the status bar (bottom right) should show something like:

   ```
   $(graph) +$150/mo  Optimis API
   ```

8. Hover over any line in the saved file → tooltip with per-service breakdown (delta, confidence, method).
9. Save again without editing → **Optimis output channel** logs `[cache hit] reusing last estimate` (no API call).
10. Click the status bar item → picks a service → opens the dashboard.

## 5. Run the automated checks

```bash
cd extension
npm test
```

This launches your local VS Code app in extension test mode and verifies:

- the extension activates
- the setup, connection, output, and estimate commands are registered
- the output command runs without throwing
- core helper behavior for file classification, hover rendering, and status bar formatting
- a real save event can drive the estimate flow with mocked git/API dependencies
- a second save with the same diff reuses the cached response instead of calling the API again
- API-error, empty-diff, missing-config, no-match, and diff-parse-failure paths behave correctly

If VS Code is installed outside the default location, set `VSCODE_EXECUTABLE` first:

```bash
VSCODE_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Electron" npm test
```

## 6. Run the API tests (optional)

```bash
cd api
SUPABASE_URL=http://localhost SUPABASE_SERVICE_KEY=dummy API_KEY=dev-secret-key \
  .venv/bin/pytest tests/test_estimate_preview.py -v
```

All 5 tests should pass. This covers: API-key enforcement, endpoint routing, estimation math, the "no-write to pr_estimates" contract, and no-match handling.

Or from the command palette: **Tasks: Run Task** → **api: test estimate_preview**.

## 7. Debug the extension itself

Use **Run and Debug** (`Cmd+Shift+D`) → pick **Extension: run in Extension Host** and press F5. A second VS Code window opens with a dev build of the extension loaded. Breakpoints work; edit `extension/src/*` and restart the host to pick up changes.

If you want the API attached to the same debugger session, pick the compound **Full stack: API + Extension Host**.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Status bar shows `Optimis: set up` | Click it to run the guided setup flow, or run **Optimis: Set Up Extension** from the command palette. |
| Status bar empty | You're on `main` (no branch diff), or no changed file matches a service's `repo_paths`. Check **Optimis** output channel. |
| API returns 500 | Check `api` terminal. Usually Supabase creds — confirm `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in `api/.env`. |
| API returns 401 | `Authorization` header missing or wrong. `optimis.apiKey` in VS Code settings must match `API_KEY` in `api/.env`. |
| `[cache hit]` but you want to retest | Delete a line on the branch, save. Any change to the branch diff invalidates the cache. |
| Command `code` not found | Open VS Code, `Cmd+Shift+P` → **Shell Command: Install 'code' command in PATH**. |

## Architecture recap

```
VS Code                    FastAPI (port 8000)               Supabase Postgres
  onDidSaveTextDocument
  └─ debounce 1s
     └─ git diff vs merge-base(main)
        └─ hash(diff) → cache check
           ├─ hit → reuse last response
           └─ miss → POST /v1/estimate/preview  ──► estimate_services()
                                                     ├─ read services
                                                     └─ read cost_records (30d)
                    ◄──────────────  ServiceEstimate[]
                    → status bar + hover
```

The preview endpoint reuses `estimate_services()` unchanged from the CI/CD path — no separate estimation logic to maintain. The only differences versus `/v1/estimate`:

- No `pr_number` required
- No write to `pr_estimates`
- No echoing of `repo` / `pr_number` in the response

That contract is asserted by `api/tests/test_estimate_preview.py`.

## What's not here yet

- Marketplace publish (it's a local `.vsix`)
- JetBrains / Neovim clients
- OAuth — only the shared API key flow
- Behavioral / AST analysis (the real differentiator — see `plans/vscode-extension-plan.md` for the integration point)

---

Ping Arnav with questions.
