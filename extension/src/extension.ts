import * as vscode from "vscode";
import * as path from "path";
import { execFile } from "child_process";
import { promisify } from "util";

import { getBranchChangedFiles, getRawBranchDiff, ChangedFile } from "./diff";
import { classifyFile } from "./classify";
import {
  postEstimatePreview,
  checkApiHealth,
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
let lastStatusBarText: string | null = null;
let lastStatusBarTooltip: string | null = null;
let statusBarVisible = false;
let setupPromptShown = false;

const exec = promisify(execFile);

type ExtensionDeps = {
  getRawBranchDiff: typeof getRawBranchDiff;
  getBranchChangedFiles: typeof getBranchChangedFiles;
  postEstimatePreview: typeof postEstimatePreview;
};

const defaultDeps: ExtensionDeps = {
  getRawBranchDiff,
  getBranchChangedFiles,
  postEstimatePreview,
};

type TestingState = {
  estimatedFileUris: string[];
  hoverEntries: Array<[string, ServiceEstimate[]]>;
  lastStatusBarText: string | null;
  lastStatusBarTooltip: string | null;
  statusBarVisible: boolean;
};

type TestingBridge = {
  deps?: Partial<ExtensionDeps>;
  config?: Record<string, unknown>;
  state?: TestingState;
};

const testingBridgeKey = "__optimisExtensionTesting";

function testingBridge(): TestingBridge {
  const globalObject = globalThis as typeof globalThis & {
    [testingBridgeKey]?: TestingBridge;
  };
  if (!globalObject[testingBridgeKey]) {
    globalObject[testingBridgeKey] = {};
  }
  return globalObject[testingBridgeKey];
}

function activeDeps(): ExtensionDeps {
  return { ...defaultDeps, ...testingBridge().deps };
}

function config() {
  return vscode.workspace.getConfiguration("optimis");
}

function configValue<T>(key: string, fallback: T): T {
  const override = testingBridge().config?.[key];
  if (override !== undefined) {
    return override as T;
  }
  return config().get<T>(key) ?? fallback;
}

function hasRequiredConfig(): boolean {
  return Boolean(configValue("apiUrl", "") && configValue("apiKey", "") && configValue("repo", ""));
}

function readApiConfig(): ApiConfig | null {
  const apiUrl = configValue("apiUrl", "");
  const apiKey = configValue("apiKey", "");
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

function clearEstimateState() {
  hoverStore.clear();
  estimatedFiles.clear();
  syncTestingState();
}

async function updateConfigValue(key: string, value: string | number | boolean): Promise<void> {
  await config().update(key, value, vscode.ConfigurationTarget.Workspace);
}

function showSetupStatus(bar: vscode.StatusBarItem, reason: "missingApi" | "missingRepo") {
  bar.command = "optimis.setup";
  bar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  if (reason === "missingRepo") {
    bar.text = "$(gear) Optimis: finish setup";
    bar.tooltip = "Optimis needs repo configuration. Click to run guided setup.";
  } else {
    bar.text = "$(gear) Optimis: set up";
    bar.tooltip = "Optimis needs API configuration. Click to run guided setup.";
  }
  showBar(bar);
}

async function detectRepoFromGit(workspaceRoot: string): Promise<string> {
  try {
    const { stdout } = await exec("git", ["config", "--get", "remote.origin.url"], {
      cwd: workspaceRoot,
    });
    const remote = stdout.trim();
    if (!remote) return "";
    const match = remote.match(/[:/]([^/:]+\/[^/]+?)(?:\.git)?$/);
    return match?.[1] ?? "";
  } catch {
    return "";
  }
}

async function promptForInput(options: vscode.InputBoxOptions): Promise<string | undefined> {
  const value = await vscode.window.showInputBox(options);
  if (value === undefined) return undefined;
  return value.trim();
}

async function runConnectionCheck(): Promise<boolean> {
  const api = readApiConfig();
  const repo = configValue("repo", "");

  if (!api || !repo) {
    const picked = await vscode.window.showWarningMessage(
      "Optimis is not configured yet.",
      "Set Up Extension"
    );
    if (picked === "Set Up Extension") {
      await runSetupFlow();
    }
    return false;
  }

  try {
    await checkApiHealth(api);
    vscode.window.showInformationMessage(`Optimis connection looks good for ${repo}.`);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(`[error] connection check failed: ${message}`);
    const picked = await vscode.window.showErrorMessage(
      `Optimis connection failed: ${message}`,
      "Set Up Extension",
      "Show Output"
    );
    if (picked === "Set Up Extension") {
      await runSetupFlow();
    } else if (picked === "Show Output") {
      output.show(true);
    }
    return false;
  }
}

async function runSetupFlow(doc?: vscode.TextDocument): Promise<boolean> {
  const workspaceRoot = doc
    ? workspaceRootFor(doc)
    : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
  const detectedRepo = workspaceRoot ? await detectRepoFromGit(workspaceRoot) : "";

  const apiUrl = await promptForInput({
    title: "Optimis Setup",
    prompt: "Optimis API URL",
    placeHolder: "https://api.optimis.dev",
    value: configValue("apiUrl", "https://api.optimis.dev"),
    ignoreFocusOut: true,
    validateInput: (value) => {
      if (!value.trim()) return "API URL is required.";
      try {
        new URL(value.trim());
        return null;
      } catch {
        return "Enter a valid URL such as https://api.optimis.dev.";
      }
    },
  });
  if (apiUrl === undefined) return false;

  const apiKey = await promptForInput({
    title: "Optimis Setup",
    prompt: "Optimis API key",
    placeHolder: "Paste your bearer token",
    password: true,
    value: configValue("apiKey", ""),
    ignoreFocusOut: true,
    validateInput: (value) => (value.trim() ? null : "API key is required."),
  });
  if (apiKey === undefined) return false;

  const repo = await promptForInput({
    title: "Optimis Setup",
    prompt: "Repository slug",
    placeHolder: "owner/repo",
    value: configValue("repo", detectedRepo || ""),
    ignoreFocusOut: true,
    validateInput: (value) =>
      /^[^/\s]+\/[^/\s]+$/.test(value.trim()) ? null : "Use owner/repo format.",
  });
  if (repo === undefined) return false;

  const baseBranch = await promptForInput({
    title: "Optimis Setup",
    prompt: "Base branch",
    placeHolder: "main",
    value: configValue("baseBranch", "main"),
    ignoreFocusOut: true,
    validateInput: (value) => (value.trim() ? null : "Base branch is required."),
  });
  if (baseBranch === undefined) return false;

  await updateConfigValue("apiUrl", apiUrl);
  await updateConfigValue("apiKey", apiKey);
  await updateConfigValue("repo", repo);
  await updateConfigValue("baseBranch", baseBranch);
  cache.clear();

  const picked = await vscode.window.showInformationMessage(
    "Optimis is configured for this workspace.",
    "Test Connection"
  );
  if (picked === "Test Connection") {
    await runConnectionCheck();
  }
  return true;
}

async function maybePromptForSetup() {
  if (setupPromptShown || hasRequiredConfig()) return;
  setupPromptShown = true;
  const picked = await vscode.window.showInformationMessage(
    "Optimis needs a few settings before it can estimate cost impact.",
    "Set Up Extension",
    "Later"
  );
  if (picked === "Set Up Extension") {
    await runSetupFlow(vscode.window.activeTextEditor?.document);
  }
}

function trackBar(bar: vscode.StatusBarItem) {
  lastStatusBarText = bar.text ?? null;
  lastStatusBarTooltip =
    typeof bar.tooltip === "string"
      ? bar.tooltip
        : bar.tooltip instanceof vscode.MarkdownString
          ? bar.tooltip.value
          : null;
  testingBridge().state = {
    estimatedFileUris: Array.from(estimatedFiles),
    hoverEntries: Array.from(hoverStore.entries()),
    lastStatusBarText,
    lastStatusBarTooltip,
    statusBarVisible,
  };
}

function syncTestingState() {
  testingBridge().state = {
    estimatedFileUris: Array.from(estimatedFiles),
    hoverEntries: Array.from(hoverStore.entries()),
    lastStatusBarText,
    lastStatusBarTooltip,
    statusBarVisible,
  };
}

function showBar(bar: vscode.StatusBarItem) {
  statusBarVisible = true;
  trackBar(bar);
  bar.show();
}

function hideBar(bar: vscode.StatusBarItem) {
  statusBarVisible = false;
  lastStatusBarText = null;
  lastStatusBarTooltip = null;
  syncTestingState();
  bar.hide();
}

function showWarning(bar: vscode.StatusBarItem, text: string) {
  bar.text = text;
  bar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  showBar(bar);
}

async function runEstimate(doc: vscode.TextDocument, bar: vscode.StatusBarItem) {
  if (!configValue("enabled", true)) return;

  const wsRoot = workspaceRootFor(doc);
  if (!wsRoot) return;

  const api = readApiConfig();
  if (!api) {
    clearEstimateState();
    showSetupStatus(bar, "missingApi");
    return;
  }

  const repo = configValue("repo", "");
  if (!repo) {
    clearEstimateState();
    showSetupStatus(bar, "missingRepo");
    return;
  }

  bar.command = "optimis.openDashboard";

  const baseBranch = configValue("baseBranch", "main");

  let rawDiff: string;
  try {
    rawDiff = await activeDeps().getRawBranchDiff(wsRoot, baseBranch);
  } catch (e) {
    // Not a git repo, or base branch missing — stay silent.
    clearEstimateState();
    output.appendLine(`[skip] ${(e as Error).message}`);
    hideBar(bar);
    return;
  }

  if (rawDiff.trim() === "") {
    // On base branch or no diff.
    clearEstimateState();
    hideBar(bar);
    return;
  }

  // Cache check before doing any work beyond the diff.
  const cached = cache.get(rawDiff);
  if (cached) {
    output.appendLine(`[cache hit] reusing last estimate`);
    updateStatusBar(bar, cached);
    trackBar(bar);
    return;
  }
  output.appendLine(`[cache miss] calling /v1/estimate/preview`);

  let files: ChangedFile[];
  try {
    files = await activeDeps().getBranchChangedFiles(wsRoot, baseBranch);
  } catch (e) {
    clearEstimateState();
    output.appendLine(`[error] diff parse: ${(e as Error).message}`);
    hideBar(bar);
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
    res = await activeDeps().postEstimatePreview(api, payload);
  } catch (e) {
    const msg = (e as Error).message;
    clearEstimateState();
    output.appendLine(`[error] ${msg}`);
    showWarning(bar, `$(warning) Optimis: ${msg.slice(0, 60)}`);
    return;
  }
  output.appendLine(`[latency] ${Date.now() - t0}ms  services=${res.services.length}`);

  cache.set(rawDiff, res);
  updateStatusBar(bar, res);
  trackBar(bar);
  statusBarVisible = true;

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
  syncTestingState();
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
  if (!hasRequiredConfig()) {
    showSetupStatus(bar, configValue("repo", "") ? "missingApi" : "missingRepo");
    void maybePromptForSetup();
  }

  const debouncedRun = debounce(
    async (doc: vscode.TextDocument) => runEstimate(doc, bar),
    () => configValue("debounceMs", 1000)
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

    vscode.commands.registerCommand("optimis.setup", async () => {
      await runSetupFlow(vscode.window.activeTextEditor?.document);
      if (!hasRequiredConfig()) {
        showSetupStatus(bar, configValue("repo", "") ? "missingApi" : "missingRepo");
        return;
      }

      const doc = vscode.window.activeTextEditor?.document;
      if (doc) {
        await runEstimate(doc, bar);
      } else {
        hideBar(bar);
      }
    }),

    vscode.commands.registerCommand("optimis.testConnection", async () => {
      await runConnectionCheck();
    }),

    vscode.commands.registerCommand(
      "optimis.openDashboard",
      openDashboardCommand(() => configValue("apiUrl", ""))
    ),

    vscode.commands.registerCommand("optimis.showOutput", () => {
      output.show(true);
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("optimis")) {
        // Invalidate cache on any config change — apiUrl/apiKey/repo all affect the response.
        cache.clear();
        if (!hasRequiredConfig()) {
          showSetupStatus(bar, configValue("repo", "") ? "missingApi" : "missingRepo");
        }
      }
    })
  );

  output.appendLine("Optimis extension activated.");
}

export function deactivate() {
  clearEstimateState();
  cache.clear();
  lastStatusBarText = null;
  lastStatusBarTooltip = null;
  statusBarVisible = false;
  setupPromptShown = false;
  testingBridge().deps = undefined;
  testingBridge().config = undefined;
  syncTestingState();
}

export const __testing = {
  setDeps(overrides: Partial<ExtensionDeps>) {
    testingBridge().deps = {
      ...testingBridge().deps,
      ...overrides,
    };
  },
  setConfig(overrides: Record<string, unknown>) {
    testingBridge().config = {
      ...testingBridge().config,
      ...overrides,
    };
  },
  resetDeps() {
    testingBridge().deps = undefined;
  },
  resetConfig() {
    testingBridge().config = undefined;
  },
  resetState() {
    clearEstimateState();
    cache.clear();
    lastStatusBarText = null;
    lastStatusBarTooltip = null;
    statusBarVisible = false;
  },
  getState() {
    return (
      testingBridge().state ?? {
        estimatedFileUris: Array.from(estimatedFiles),
        hoverEntries: Array.from(hoverStore.entries()),
        lastStatusBarText,
        lastStatusBarTooltip,
        statusBarVisible,
      }
    );
  },
};
