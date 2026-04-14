# Plan: VS Code Extension for Optimis

## Context

`docs/specs/ide-extension-spec.md` describes a VS Code extension that shows estimated cost impact on file save, reusing the Phase 2 estimation API that already ships in CI/CD. Phase 2 is live: `POST /v1/estimate`, service registry, 30-day baselines, and the GitHub Action are all built (`api/app/services/estimation.py`, `action/src/*`).

We're building the **internal dogfood MVP** of that extension — enough to answer the "when to revisit" questions in the spec (does pre-push visibility change behavior? is <2s latency achievable?) without the polish cost of a Marketplace release.

**Decisions locked in:**
- New backend endpoint `POST /v1/estimate/preview` — same logic as `/estimate`, no `pr_number`, no DB write.
- API-key auth, pasted into VS Code settings (same bearer key as CI/CD).
- Trigger: debounced file save (1s), per spec.
- Scope: `.vsix` build, installed locally. Status bar + hover + one command.

## Architecture

```
VS Code                         Optimis API                       Supabase
  on save (debounced 1s)
  ├─ git diff --name-status     POST /v1/estimate/preview
  │  HEAD -- <file>      ──────► (new, no pr_number)     ──────► services, cost_records
  ├─ classifyFile()               estimate_services()              (read only)
  └─ fetch estimate       ◄──────  ServiceEstimate[]
     render status bar + hover
```

No new tables, no new DB writes. The extension is a thin client; all attribution logic stays in the API.

## Deliverables

1. New backend endpoint `POST /v1/estimate/preview`
2. New package at repo root: `extension/` (sibling to `action/`, `api/`, `web/`)
3. `.vsix` buildable via `vsce package`
4. README with install + configure instructions

## Step 1 — Backend: add `/v1/estimate/preview`

**File:** `api/app/routes/estimates.py`

Add a new route next to `estimate()`:

```python
class EstimatePreviewRequest(BaseModel):
    repo: str
    changed_files: list[dict]  # [{path, change_type}]
    threshold_pct: float = 10.0

class EstimatePreviewResponse(BaseModel):
    total_delta_usd: float
    gate_status: str
    services: list[ServiceEstimate]
    estimated_at: datetime

@router.post("/estimate/preview", response_model=EstimatePreviewResponse)
def estimate_preview(
    body: EstimatePreviewRequest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    service_estimates, total_delta, gate_status = estimate_services(
        db, body.changed_files, body.threshold_pct
    )
    return EstimatePreviewResponse(
        total_delta_usd=total_delta,
        gate_status=gate_status,
        services=service_estimates,
        estimated_at=datetime.now(timezone.utc),
    )
```

**Add schemas** to `api/app/schemas/estimate.py` (`EstimatePreviewRequest`, `EstimatePreviewResponse`).

**Why a new endpoint, not an optional `pr_number`:** the response schema also differs (no `repo`/`pr_number` echoed back since IDE already knows them), and the DB side-effect on `/estimate` is intentional for CI/CD audit trail. Keeping them separate avoids conditional logic in one handler.

**Reuses:** `estimate_services()` in `api/app/services/estimation.py:51` — unchanged.

## Step 2 — Scaffold `extension/`

```
extension/
├── package.json          # VS Code manifest + deps
├── tsconfig.json
├── esbuild.js            # bundler (matches action/ pattern)
├── .vscodeignore
├── README.md
└── src/
    ├── extension.ts      # activate/deactivate
    ├── api-client.ts     # POST /v1/estimate/preview
    ├── diff.ts           # git diff against HEAD for one file
    ├── classify.ts       # ported from action/src/diff-parser.ts
    ├── statusBar.ts      # StatusBarItem lifecycle
    └── hover.ts          # HoverProvider for per-service breakdown
```

**`package.json` essentials:**

```json
{
  "name": "optimis-vscode",
  "publisher": "optimis-labs",
  "engines": { "vscode": "^1.85.0" },
  "activationEvents": ["onStartupFinished"],
  "contributes": {
    "configuration": {
      "title": "Optimis",
      "properties": {
        "optimis.apiUrl":    { "type": "string", "default": "https://api.optimis.dev" },
        "optimis.apiKey":    { "type": "string", "default": "", "markdownDescription": "Paste your Optimis API key" },
        "optimis.repo":      { "type": "string", "default": "", "description": "owner/repo — used as the repo field in estimate requests" },
        "optimis.debounceMs":{ "type": "number", "default": 1000 },
        "optimis.enabled":   { "type": "boolean", "default": true }
      }
    },
    "commands": [
      { "command": "optimis.estimateNow", "title": "Optimis: Estimate Cost Impact" },
      { "command": "optimis.openDashboard", "title": "Optimis: Open Dashboard for Service" }
    ]
  }
}
```

**Build deps:** `typescript`, `esbuild`, `@types/vscode`, `@types/node`, `@vscode/vsce`. No `vscode` runtime dep — it's ambient.

## Step 3 — Core logic (`src/extension.ts`)

```ts
export function activate(ctx: vscode.ExtensionContext) {
  const bar = createStatusBar(ctx);
  const hoverStore = new Map<string, ServiceEstimate[]>();  // fileUri → last result

  ctx.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(debounce(async (doc) => {
      if (!isEnabled() || !isInWorkspace(doc)) return;
      const files = await gitDiffSingleFile(doc);     // [{path, change_type}]
      if (files.length === 0) { bar.hide(); return; }
      try {
        const res = await postEstimatePreview(files);
        updateStatusBar(bar, res);
        hoverStore.set(doc.uri.toString(), res.services);
      } catch (e) {
        bar.text = "$(warning) Optimis: " + (e as Error).message;
      }
    }, getDebounceMs())),

    vscode.languages.registerHoverProvider({ scheme: "file" }, {
      provideHover: (doc) => buildHover(hoverStore.get(doc.uri.toString())),
    }),

    vscode.commands.registerCommand("optimis.estimateNow", /* manual trigger */),
    vscode.commands.registerCommand("optimis.openDashboard", openDashboardForService),
  );
}
```

**Key behaviors:**
- `gitDiffSingleFile(doc)` uses `child_process.execFile("git", ["diff", "--name-status", "HEAD", "--", doc.fileName])` scoped to the workspace folder. If empty → hide status bar.
- `classifyFile()` is a direct port of `action/src/diff-parser.ts:39-52` — keep the logic identical so IDE and CI/CD match.
- Status bar text: `$(graph) +$142/mo  auth-service` (top service by |delta|) or `$(check) no cost impact`. Color: red if `gate_status === "fail"`, default otherwise.
- Hover: markdown table of all services with `delta_usd`, `confidence`, `method`, plus a command link to `optimis.openDashboard` per service.
- `openDashboardForService` opens `{apiUrl-host}/services/{service_id}` via `vscode.env.openExternal`.

**Reuse from `action/src/`:**
- `diff-parser.ts:classifyFile` → copy into `extension/src/classify.ts` (don't import — keeps extension self-contained, action is already bundled for GH runners).
- `api-client.ts:postEstimate` pattern → adapt to `postEstimatePreview` with new request/response shape.

## Step 4 — Build + distribute

- `npm run package` → `esbuild src/extension.ts --bundle --external:vscode --platform=node --outfile=dist/extension.js`
- `npx vsce package --no-dependencies` → produces `optimis-vscode-0.1.0.vsix`
- Install locally: `code --install-extension optimis-vscode-0.1.0.vsix`
- README documents the three required settings (`apiUrl`, `apiKey`, `repo`).

## Files to Modify / Create

**Modify:**
- `api/app/routes/estimates.py` — add `estimate_preview` route
- `api/app/schemas/estimate.py` — add `EstimatePreviewRequest` / `EstimatePreviewResponse`
- `README.md` (root) — add `extension/` to the directory table

**Create:**
- `extension/package.json`, `tsconfig.json`, `esbuild.js`, `.vscodeignore`, `README.md`
- `extension/src/{extension,api-client,diff,classify,statusBar,hover}.ts`

**Do NOT touch:**
- `api/app/services/estimation.py` — unchanged
- `action/src/*` — reference only
- Database schema — no migrations needed

## Verification

1. **Backend unit test** in `api/tests/` (follow existing pattern):
   - `POST /v1/estimate/preview` with sample `changed_files` → returns `ServiceEstimate[]` with correct deltas
   - Confirm no row written to `pr_estimates` after the call
   - Confirm 401 without API key

2. **Manual extension test (golden path):**
   - `npm run package` in `extension/`, install `.vsix` into local VS Code
   - Set `optimis.apiUrl` to local API (`http://localhost:8000`), paste dev API key, set `optimis.repo` to an org-connected repo
   - Start `api/` locally with seeded demo data (`api/seed/`)
   - Open a file matching a seeded service's `repo_paths` (e.g., `lambdas/auth/handler.py`), edit a line, save
   - Within ~1s: status bar shows `+$X.XX/mo auth-service`
   - Hover over any line in the file → tooltip lists all affected services
   - Click service link in hover → dashboard opens for that service

3. **Edge cases to manually verify:**
   - File not matching any service → status bar hides
   - Saved file with no git diff vs HEAD → status bar hides
   - Invalid API key → status bar shows warning text, no crashes
   - Network failure → graceful error in status bar, next save retries
   - Workspace with no git repo → extension stays silent, no errors

4. **Latency check** (answers spec's "<2s acceptable" question):
   - Log `Date.now()` before/after the fetch; confirm p50 < 800ms, p95 < 2s on seeded data.

## Out of Scope (explicit)

- JetBrains / Neovim ports (spec: Phase 3)
- Marketplace publishing, icon, telemetry
- OAuth / Supabase auth flow (follow-up once API key flow proves the hypothesis)
- Line-level highlighting of "which lines drove the delta" (spec line 35) — current estimator is per-file, not per-line; would require estimator changes
- Writing IDE-triggered estimates to a history table
