# Optimis VS Code Extension

Pre-deployment cloud cost visibility in your editor. On file save, the extension diffs your current branch against `main`, sends the changed files to the Optimis estimation API, and shows the estimated monthly cost impact in the status bar.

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

## Configure

Open VS Code settings and set:

| Setting | Required | Example |
|---|---|---|
| `optimis.apiUrl` | yes | `https://api.optimis.dev` (no trailing `/v1`) |
| `optimis.apiKey` | yes | Your bearer API key |
| `optimis.repo` | yes | `acme/backend` |
| `optimis.baseBranch` | no | `main` (default) |
| `optimis.debounceMs` | no | `1000` (default) |
| `optimis.enabled` | no | `true` (default) |

## Commands

- **Optimis: Estimate Cost Impact** — manually trigger estimation
- **Optimis: Open Dashboard for Service** — open dashboard for the top-impacted service
- **Optimis: Show Output Log** — open the Optimis output channel (cache hit/miss, latency)

## Troubleshooting

- **Status bar stays empty**: You're on the base branch, nothing has changed on your branch, or no changed file matches a service's `repo_paths`.
- **Warning in status bar**: Check `Optimis: Show Output Log` — usually an API key, URL, or network issue.
- **Latency check**: Open the output channel to see per-request latency logs.

## Out of scope for v0.1

- JetBrains / Neovim ports
- Marketplace publishing
- OAuth / Supabase auth
- Line-level highlighting
- Behavioral / AST analysis (planned; see `plans/vscode-extension-plan.md`)
