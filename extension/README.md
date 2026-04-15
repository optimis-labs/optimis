# Optimis VS Code Extension

Pre-deployment cloud cost visibility in your editor. On file save, the extension diffs your current branch against `main`, sends the changed files to the Optimis estimation API, and shows the estimated monthly cost impact in the status bar.

The extension does not talk to Supabase directly. It talks to the Optimis API, and the API uses Supabase-backed service and cost data.

**Status:** v0.1 internal dogfood MVP.

## What it does

- On save (debounced 1s), diffs current branch against the merge-base with `main`.
- Sends all changed files on the branch to `POST /v1/estimate/preview`.
- Displays branch-level cost delta in the status bar: `$(graph) +$142/mo (3 services)`.
- Hover over any changed file → per-service breakdown with confidence and method.
- Content-hash cache: saves that don't change the diff skip the API call entirely.

## Install

```bash
cd extension
npm install
npm run package
code --install-extension optimis-vscode-0.1.0.vsix
```

## Test

```bash
cd extension
npm test
```

This runs a local extension-host suite against your installed VS Code app. It currently verifies:

- extension activation
- command registration
- output-command execution
- helper behavior for file classification, hover markdown, and status bar rendering
- the debounced save flow using mocked git diff + preview API dependencies
- cache reuse on a second save with the same branch diff

If VS Code is not installed in the default location, set `VSCODE_EXECUTABLE` to the app binary first.

## Configure

The easiest path is:

1. Run **Optimis: Set Up Extension**
2. Enter your API URL, API key, repo slug, and base branch
3. Run **Optimis: Test Connection** if you want to verify the API before saving files

You can still configure manually in VS Code settings:

| Setting | Required | Example |
|---|---|---|
| `optimis.apiUrl` | yes | `https://api.optimis.dev` (no trailing `/v1`) |
| `optimis.apiKey` | yes | Your bearer API key |
| `optimis.repo` | yes | `acme/backend` |
| `optimis.baseBranch` | no | `main` (default) |
| `optimis.debounceMs` | no | `1000` (default) |
| `optimis.enabled` | no | `true` (default) |

## Commands

- **Optimis: Set Up Extension** — guided setup for API URL, API key, repo, and base branch
- **Optimis: Test Connection** — checks `GET /health` against your configured API URL
- **Optimis: Estimate Cost Impact** — manually trigger estimation
- **Optimis: Open Dashboard for Service** — open dashboard for the top-impacted service
- **Optimis: Show Output Log** — open the Optimis output channel (cache hit/miss, latency)

## Troubleshooting

- **Status bar shows `Optimis: set up`**: Click it to run guided setup for the current workspace.
- **Status bar stays empty**: You're on the base branch, nothing has changed on your branch, or no changed file matches a service's `repo_paths`.
- **Warning in status bar**: Check `Optimis: Show Output Log` — usually an API key, URL, or network issue.
- **Latency check**: Open the output channel to see per-request latency logs.
- **`npm test` can't find VS Code**: Set `VSCODE_EXECUTABLE` to your local VS Code binary, for example `/Applications/Visual Studio Code.app/Contents/MacOS/Electron`.

## Out of scope for v0.1

- JetBrains / Neovim ports
- Marketplace publishing
- OAuth / Supabase auth
- Line-level highlighting
- Behavioral / AST analysis (planned; see `plans/vscode-extension-plan.md`)
