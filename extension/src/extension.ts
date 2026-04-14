import * as vscode from "vscode";
import * as path from "path";

import { getBranchChangedFiles, getRawBranchDiff, ChangedFile } from "./diff";
import { classifyFile } from "./classify";
import {
  postEstimatePreview,
  EstimatePreviewResponse,
  ServiceEstimate,
  ApiConfig,
} from "./api-client";
import { EstimateCache } from "./cache";
import { createStatusBar, updateStatusBar } from "./statusBar";
import { buildHover } from "./hover";

const cache = new EstimateCache<EstimatePreviewResponse>();

// fileUri.toString() → services breakdown for the hover provider.
// Only files whose path was in the last branch diff get an entry.
const hoverStore = new Map<string, ServiceEstimate[]>();
const estimatedFiles = new Set<string>();

let output: vscode.OutputChannel;

function config() {
  return vscode.workspace.getConfiguration("optimis");
}

function readApiConfig(): ApiConfig | null {
  const c = config();
  const apiUrl = c.get<string>("apiUrl") ?? "";
  const apiKey = c.get<string>("apiKey") ?? "";
  if (!apiUrl || !apiKey) return null;
  return { apiUrl, apiKey };
}

function dashboardOriginFromApiUrl(apiUrl: string): string {
  try {
    const u = new URL(apiUrl);
    const host = u.host.replace(/^api\./, "");
    return `${u.protocol}//${host}`;
  } catch {
    return apiUrl;
  }
}

function debounce<T extends (...args: never[]) => Promise<void> | void>(
  fn: T,
  getDelayMs: () => number
) {
  let timer: NodeJS.Timeout | undefined;
  return (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void fn(...args);
    }, getDelayMs());
  };
}

function workspaceRootFor(doc: vscode.TextDocument): string | null {
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  return folder ? folder.uri.fsPath : null;
}

async function runEstimate(doc: vscode.TextDocument, bar: vscode.StatusBarItem) {
  if (!config().get<boolean>("enabled", true)) return;

  const wsRoot = workspaceRootFor(doc);
  if (!wsRoot) return;

  const api = readApiConfig();
  if (!api) {
    bar.text = "$(warning) Optimis: configure apiUrl + apiKey";
    bar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    bar.show();
    return;
  }

  const repo = config().get<string>("repo") ?? "";
  if (!repo) {
    bar.text = "$(warning) Optimis: set optimis.repo";
    bar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    bar.show();
    return;
  }

  const baseBranch = config().get<string>("baseBranch") ?? "main";

  let rawDiff: string;
  try {
    rawDiff = await getRawBranchDiff(wsRoot, baseBranch);
  } catch (e) {
    // Not a git repo, or base branch missing — stay silent.
    output.appendLine(`[skip] ${(e as Error).message}`);
    bar.hide();
    return;
  }

  if (rawDiff.trim() === "") {
    // On base branch or no diff.
    hoverStore.clear();
    estimatedFiles.clear();
    bar.hide();
    return;
  }

  // Cache check before doing any work beyond the diff.
  const cached = cache.get(rawDiff);
  if (cached) {
    output.appendLine(`[cache hit] reusing last estimate`);
    updateStatusBar(bar, cached);
    return;
  }
  output.appendLine(`[cache miss] calling /v1/estimate/preview`);

  let files: ChangedFile[];
  try {
    files = await getBranchChangedFiles(wsRoot, baseBranch);
  } catch (e) {
    output.appendLine(`[error] diff parse: ${(e as Error).message}`);
    bar.hide();
    return;
  }

  const payload = {
    repo,
    changed_files: files.map((f) => ({
      path: f.path,
      change_type: classifyFile(f.path),
    })),
    threshold_pct: 10.0,
  };

  const t0 = Date.now();
  let res: EstimatePreviewResponse;
  try {
    res = await postEstimatePreview(api, payload);
  } catch (e) {
    const msg = (e as Error).message;
    output.appendLine(`[error] ${msg}`);
    bar.text = `$(warning) Optimis: ${msg.slice(0, 60)}`;
    bar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    bar.show();
    return;
  }
  output.appendLine(`[latency] ${Date.now() - t0}ms  services=${res.services.length}`);

  cache.set(rawDiff, res);
  updateStatusBar(bar, res);

  // Rebuild the hover index: every file in the branch diff maps to the same
  // services breakdown. The set is used by the hover provider to stay silent
  // on files that aren't part of this branch's changes.
  hoverStore.clear();
  estimatedFiles.clear();
  for (const f of files) {
    const absolute = path.join(wsRoot, f.path);
    const uri = vscode.Uri.file(absolute).toString();
    hoverStore.set(uri, res.services);
    estimatedFiles.add(uri);
  }
}

function openDashboardCommand(apiUrlReader: () => string) {
  return async (serviceIdArg?: string) => {
    let serviceId = serviceIdArg;

    if (!serviceId) {
      // No arg: ask the user to pick from the current estimate.
      const anyEntry = hoverStore.values().next().value as ServiceEstimate[] | undefined;
      if (!anyEntry || anyEntry.length === 0) {
        vscode.window.showInformationMessage("Optimis: no current estimate. Save a file first.");
        return;
      }
      const picked = await vscode.window.showQuickPick(
        anyEntry.map((s) => ({ label: s.service_name, description: s.service_id, id: s.service_id })),
        { placeHolder: "Open dashboard for which service?" }
      );
      if (!picked) return;
      serviceId = picked.id;
    }

    const origin = dashboardOriginFromApiUrl(apiUrlReader());
    const url = `${origin}/services/${encodeURIComponent(serviceId)}`;
    void vscode.env.openExternal(vscode.Uri.parse(url));
  };
}

export function activate(ctx: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel("Optimis");
  ctx.subscriptions.push(output);

  const bar = createStatusBar(ctx);

  const debouncedRun = debounce(
    async (doc: vscode.TextDocument) => runEstimate(doc, bar),
    () => config().get<number>("debounceMs") ?? 1000
  );

  ctx.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.uri.scheme !== "file") return;
      debouncedRun(doc);
    }),

    vscode.languages.registerHoverProvider(
      { scheme: "file" },
      {
        provideHover(doc) {
          if (!estimatedFiles.has(doc.uri.toString())) return null;
          return buildHover(hoverStore.get(doc.uri.toString()));
        },
      }
    ),

    vscode.commands.registerCommand("optimis.estimateNow", async () => {
      const doc = vscode.window.activeTextEditor?.document;
      if (!doc) {
        vscode.window.showInformationMessage("Optimis: open a file first.");
        return;
      }
      await runEstimate(doc, bar);
    }),

    vscode.commands.registerCommand(
      "optimis.openDashboard",
      openDashboardCommand(() => config().get<string>("apiUrl") ?? "")
    ),

    vscode.commands.registerCommand("optimis.showOutput", () => {
      output.show(true);
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("optimis")) {
        // Invalidate cache on any config change — apiUrl/apiKey/repo all affect the response.
        cache.clear();
      }
    })
  );

  output.appendLine("Optimis extension activated.");
}

export function deactivate() {
  hoverStore.clear();
  estimatedFiles.clear();
  cache.clear();
}
