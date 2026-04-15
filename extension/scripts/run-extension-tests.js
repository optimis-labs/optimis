const { existsSync, mkdtempSync, readFileSync } = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

function resolveVsCodeExecutable() {
  if (process.env.VSCODE_EXECUTABLE) {
    return process.env.VSCODE_EXECUTABLE;
  }

  const platform = process.platform;
  const candidates = {
    darwin: [
      "/Applications/Visual Studio Code.app/Contents/MacOS/Electron",
      path.join(os.homedir(), "Applications/Visual Studio Code.app/Contents/MacOS/Electron"),
    ],
    linux: ["/usr/share/code/code", "/snap/bin/code", "/usr/bin/code"],
    win32: [
      "C:\\Program Files\\Microsoft VS Code\\Code.exe",
      "C:\\Program Files (x86)\\Microsoft VS Code\\Code.exe",
      path.join(process.env.LOCALAPPDATA || "", "Programs\\Microsoft VS Code\\Code.exe"),
    ],
  }[platform] || [];

  const match = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!match) {
    throw new Error(
      "Could not find a VS Code executable. Set VSCODE_EXECUTABLE to the Electron/Code binary."
    );
  }
  return match;
}

function run() {
  const extensionPath = path.resolve(__dirname, "..");
  const workspacePath = path.resolve(extensionPath, "..");
  const testsPath = path.join(extensionPath, "out", "test", "run.js");

  if (!existsSync(testsPath)) {
    throw new Error(`Compiled test entrypoint not found: ${testsPath}`);
  }

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "optimis-vscode-test-"));
  const userDataDir = path.join(tempRoot, "user-data");
  const extensionsDir = path.join(tempRoot, "extensions");
  const resultPath = path.join(tempRoot, "result.json");
  const executable = resolveVsCodeExecutable();

  const args = [
    "--extensionDevelopmentPath=" + extensionPath,
    "--extensionTestsPath=" + testsPath,
    "--user-data-dir=" + userDataDir,
    "--extensions-dir=" + extensionsDir,
    "--disable-extensions",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-workspace-trust",
    "--no-sandbox",
    workspacePath,
  ];

  const child = spawn(executable, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      OPTIMIS_EXTENSION_TEST: "1",
      OPTIMIS_EXTENSION_TEST_RESULT: resultPath,
    },
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }

    if (existsSync(resultPath)) {
      const result = JSON.parse(readFileSync(resultPath, "utf8"));
      if (result.status === "passed") {
        process.exit(0);
      }
      if (result.status === "failed") {
        console.error(result.message);
        process.exit(1);
      }
    }

    process.exit(code ?? 1);
  });
}

run();
