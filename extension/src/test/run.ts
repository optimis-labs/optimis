import * as assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";

import { classifyFile } from "../classify";
import { buildHover } from "../hover";
import { updateStatusBar } from "../statusBar";
import type { EstimatePreviewResponse } from "../api-client";
import { __testing } from "../extension";

function makeResponse(
  overrides: Partial<EstimatePreviewResponse> = {}
): EstimatePreviewResponse {
  return {
    total_delta_usd: 100.05,
    gate_status: "pass",
    estimated_at: "2026-04-15T00:00:00Z",
    services: [
      {
        service_id: "auth-service",
        service_name: "Auth Service",
        delta_usd: 100.05,
        confidence: "high",
        method: "baseline_pct",
      },
    ],
    ...overrides,
  };
}

async function testExtensionActivates() {
  const extension = vscode.extensions.getExtension("optimis-labs.optimis-vscode");
  assert.ok(extension, "Extension should be registered in the test host");

  await extension.activate();
  assert.equal(extension.isActive, true, "Extension should activate successfully");

  const commands = await vscode.commands.getCommands(true);
  for (const command of [
    "optimis.setup",
    "optimis.testConnection",
    "optimis.estimateNow",
    "optimis.openDashboard",
    "optimis.showOutput",
  ]) {
    assert.ok(commands.includes(command), `Expected command to be registered: ${command}`);
  }

  await vscode.commands.executeCommand("optimis.showOutput");
}

function testClassifyFile() {
  assert.equal(classifyFile("infra/main.tf"), "infra");
  assert.equal(classifyFile("services/auth/handler.ts"), "application");
  assert.equal(classifyFile("deploy/config.yaml"), "infra");
  assert.equal(classifyFile("config/app.json"), "config");
  assert.equal(classifyFile("docs/README.md"), "other");
}

function testBuildHover() {
  const hover = buildHover(makeResponse().services);
  assert.ok(hover, "Hover should be created when services are present");
  assert.ok(hover?.contents.length, "Hover should include markdown content");

  const markdown = hover?.contents[0];
  assert.ok(markdown instanceof vscode.MarkdownString, "Hover should render markdown");
  assert.match(markdown.value, /Optimis cost estimate/);
  assert.match(markdown.value, /Auth Service/);
  assert.match(markdown.value, /command:optimis\.openDashboard/);
}

function testUpdateStatusBar() {
  let didShow = false;
  const bar = {
    text: "",
    tooltip: undefined,
    backgroundColor: undefined,
    show() {
      didShow = true;
    },
  } as unknown as vscode.StatusBarItem;

  updateStatusBar(bar, makeResponse());
  assert.equal(didShow, true, "Status bar should be shown when a result is present");
  assert.match(bar.text, /\$100\/mo/);
  assert.match(String(bar.tooltip), /Optimis estimate \(pass\)/);

  updateStatusBar(
    bar,
    makeResponse({
      total_delta_usd: 0,
      services: [],
    })
  );
  assert.match(bar.text, /no cost impact/);
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out after ${timeoutMs}ms`);
}

async function withMockDocument(
  testName: string,
  run: (args: {
    repoRoot: string;
    relativePath: string;
    absolutePath: string;
    docUri: vscode.Uri;
    doc: vscode.TextDocument;
    editor: vscode.TextEditor;
  }) => Promise<void>
) {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(workspaceFolder, "Expected a workspace folder in the extension host");

  const repoRoot = workspaceFolder.uri.fsPath;
  const relativePath = path.join("extension", ".vscode-test", testName, "auth.ts");
  const absolutePath = path.join(repoRoot, relativePath);
  const docUri = vscode.Uri.file(absolutePath);

  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, "export const handler = () => 'ok';\n", "utf8");

  const doc = await vscode.workspace.openTextDocument(docUri);
  const editor = await vscode.window.showTextDocument(doc);

  await run({ repoRoot, relativePath, absolutePath, docUri, doc, editor });
}

function baseTestConfig() {
  __testing.resetState();
  __testing.setConfig({
    enabled: true,
    apiUrl: "http://mock.optimis.test",
    apiKey: "test-key",
    repo: "optimis-labs/optimis",
    baseBranch: "main",
    debounceMs: 10,
  });
}

async function testSaveTriggeredEstimateFlow() {
  await withMockDocument("integration-success", async ({ relativePath, docUri, doc, editor }) => {
    const response = makeResponse();
    const calls: Array<{ apiUrl: string; apiKey: string; repo: string; changed_files: string[] }> = [];

    baseTestConfig();
    __testing.setDeps({
      async getRawBranchDiff() {
        return `A\t${relativePath}\n`;
      },
      async getBranchChangedFiles() {
        return [{ path: relativePath, change_type: "added" }];
      },
      async postEstimatePreview(api, body) {
        calls.push({
          apiUrl: api.apiUrl,
          apiKey: api.apiKey,
          repo: body.repo,
          changed_files: body.changed_files.map((file) => `${file.path}:${file.change_type}`),
        });
        return response;
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const changed = true;\n");
    });
    await doc.save();

    await waitFor(() => calls.length === 1);

    assert.equal(calls.length, 1, "Expected one preview API call after save");
    assert.equal(calls[0].apiUrl, "http://mock.optimis.test");
    assert.equal(calls[0].apiKey, "test-key");
    assert.equal(calls[0].repo, "optimis-labs/optimis");
    assert.deepEqual(calls[0].changed_files, [`${relativePath}:application`]);

    const state = __testing.getState();
    assert.equal(state.statusBarVisible, true, "Status bar should be shown after a matching save");
    assert.match(state.lastStatusBarText ?? "", /\$100\/mo/);
    assert.ok(state.estimatedFileUris.includes(docUri.toString()));

    const hoverResults = (await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      docUri,
      new vscode.Position(0, 0)
    )) as vscode.Hover[];
    assert.ok(hoverResults.length > 0, "Expected hover content for the estimated file");

    const markdown = hoverResults[0].contents[0];
    assert.ok(markdown instanceof vscode.MarkdownString, "Expected markdown hover contents");
    assert.match(markdown.value, /Auth Service/);
    assert.match(markdown.value, /\+\$100\.05\/mo/);

    await doc.save();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(calls.length, 1, "Expected cache hit on identical diff after a second save");
  });
  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function testApiFailureShowsWarning() {
  await withMockDocument("integration-api-error", async ({ relativePath, doc, editor }) => {
    let apiCalls = 0;

    baseTestConfig();
    __testing.setDeps({
      async getRawBranchDiff() {
        return `A\t${relativePath}\n`;
      },
      async getBranchChangedFiles() {
        return [{ path: relativePath, change_type: "added" }];
      },
      async postEstimatePreview() {
        apiCalls += 1;
        throw new Error("Optimis API 500: mock failure payload for testing");
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const broken = true;\n");
    });
    await doc.save();

    await waitFor(() => (__testing.getState().lastStatusBarText ?? "").includes("Optimis: Optimis API 500"));

    const state = __testing.getState();
    assert.equal(apiCalls, 1, "Expected one failed API call");
    assert.equal(state.statusBarVisible, true, "Warning state should still show the status bar");
    assert.match(state.lastStatusBarText ?? "", /\$\(warning\) Optimis: Optimis API 500/);
    assert.equal(state.estimatedFileUris.length, 0, "Failed estimates should not populate hover state");
  });

  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function testEmptyDiffHidesState() {
  await withMockDocument("integration-empty-diff", async ({ docUri, doc, editor }) => {
    let branchFilesCalls = 0;
    let apiCalls = 0;

    baseTestConfig();
    __testing.setDeps({
      async getRawBranchDiff() {
        return "";
      },
      async getBranchChangedFiles() {
        branchFilesCalls += 1;
        return [];
      },
      async postEstimatePreview() {
        apiCalls += 1;
        return makeResponse();
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const noop = true;\n");
    });
    await doc.save();

    await waitFor(() => __testing.getState().statusBarVisible === false);

    const state = __testing.getState();
    assert.equal(branchFilesCalls, 0, "Empty diff should not request parsed changed files");
    assert.equal(apiCalls, 0, "Empty diff should not call the preview API");
    assert.equal(state.statusBarVisible, false, "Status bar should stay hidden");
    assert.equal(state.estimatedFileUris.length, 0, "No hover state should be recorded");

    const hoverResults = (await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      docUri,
      new vscode.Position(0, 0)
    )) as vscode.Hover[];
    assert.equal(hoverResults.length, 0, "No diff should produce no hover results");
  });

  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function testNoMatchShowsNoCostImpact() {
  await withMockDocument("integration-no-match", async ({ relativePath, docUri, doc, editor }) => {
    let apiCalls = 0;

    baseTestConfig();
    __testing.setDeps({
      async getRawBranchDiff() {
        return `A\t${relativePath}\n`;
      },
      async getBranchChangedFiles() {
        return [{ path: relativePath, change_type: "added" }];
      },
      async postEstimatePreview() {
        apiCalls += 1;
        return makeResponse({
          total_delta_usd: 0,
          services: [],
          gate_status: "pass",
        });
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const nomatch = true;\n");
    });
    await doc.save();

    await waitFor(() => (__testing.getState().lastStatusBarText ?? "").includes("no cost impact"));

    const state = __testing.getState();
    assert.equal(apiCalls, 1, "Expected one API call for the no-match response");
    assert.match(state.lastStatusBarText ?? "", /no cost impact/);
    assert.equal(state.statusBarVisible, true, "No-impact state should still be visible");
    assert.ok(state.estimatedFileUris.includes(docUri.toString()), "Changed file should still be tracked");

    const hoverResults = (await vscode.commands.executeCommand(
      "vscode.executeHoverProvider",
      docUri,
      new vscode.Position(0, 0)
    )) as vscode.Hover[];
    assert.equal(hoverResults.length, 0, "No matched services should produce no hover content");
  });

  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function testMissingConfigShowsSetupCta() {
  await withMockDocument("integration-missing-config", async ({ doc, editor }) => {
    let rawDiffCalls = 0;

    __testing.resetState();
    __testing.setConfig({
      enabled: true,
      apiUrl: "",
      apiKey: "",
      repo: "optimis-labs/optimis",
      debounceMs: 10,
    });
    __testing.setDeps({
      async getRawBranchDiff() {
        rawDiffCalls += 1;
        return "unexpected";
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const configless = true;\n");
    });
    await doc.save();

    await waitFor(() => (__testing.getState().lastStatusBarText ?? "").includes("Optimis: set up"));

    const state = __testing.getState();
    assert.equal(rawDiffCalls, 0, "Missing API config should short-circuit before git diff work");
    assert.match(state.lastStatusBarText ?? "", /Optimis: set up/);
    assert.equal(state.statusBarVisible, true);
  });

  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function testDiffParseFailureHidesStatus() {
  await withMockDocument("integration-diff-error", async ({ relativePath, doc, editor }) => {
    let apiCalls = 0;

    baseTestConfig();
    __testing.setDeps({
      async getRawBranchDiff() {
        return `A\t${relativePath}\n`;
      },
      async getBranchChangedFiles() {
        throw new Error("mock diff parse failure");
      },
      async postEstimatePreview() {
        apiCalls += 1;
        return makeResponse();
      },
    });

    await editor.edit((edit) => {
      edit.insert(new vscode.Position(doc.lineCount, 0), "\nexport const diffbroken = true;\n");
    });
    await doc.save();

    await waitFor(() => __testing.getState().statusBarVisible === false);

    const state = __testing.getState();
    assert.equal(apiCalls, 0, "Diff parsing failure should not call the preview API");
    assert.equal(state.statusBarVisible, false, "Diff parsing failure should hide the status bar");
    assert.equal(state.estimatedFileUris.length, 0);
  });

  __testing.resetDeps();
  __testing.resetConfig();
  __testing.resetState();
}

async function resetTestingHarness() {
    __testing.resetDeps();
    __testing.resetConfig();
    __testing.resetState();
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (workspaceFolder) {
      await rm(path.join(workspaceFolder.uri.fsPath, "extension", ".vscode-test"), {
        recursive: true,
        force: true,
      });
    }
}

export async function run() {
  const resultPath = process.env.OPTIMIS_EXTENSION_TEST_RESULT;

  try {
    await testExtensionActivates();
    testClassifyFile();
    testBuildHover();
    testUpdateStatusBar();
    await testSaveTriggeredEstimateFlow();
    await testApiFailureShowsWarning();
    await testEmptyDiffHidesState();
    await testNoMatchShowsNoCostImpact();
    await testMissingConfigShowsSetupCta();
    await testDiffParseFailureHidesStatus();

    if (resultPath) {
      await writeFile(resultPath, JSON.stringify({ status: "passed" }), "utf8");
    }
  } catch (error) {
    if (resultPath) {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      await writeFile(resultPath, JSON.stringify({ status: "failed", message }), "utf8");
    }
    throw error;
  } finally {
    await resetTestingHarness();
    await vscode.commands.executeCommand("workbench.action.closeWindow");
  }
}
