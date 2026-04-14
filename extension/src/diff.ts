import { execFile } from "child_process";
import { promisify } from "util";

const exec = promisify(execFile);

export interface ChangedFile {
  path: string;
  change_type: "added" | "modified" | "removed";
}

function parseDiffOutput(raw: string): ChangedFile[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [statusCode, ...pathParts] = line.split("\t");
      const filePath = pathParts[pathParts.length - 1];
      let change_type: ChangedFile["change_type"] = "modified";
      if (statusCode.startsWith("A")) change_type = "added";
      else if (statusCode.startsWith("D")) change_type = "removed";
      else if (statusCode.startsWith("R")) change_type = "modified";
      return { path: filePath, change_type };
    });
}

async function mergeBase(workspaceRoot: string, baseBranch: string): Promise<string> {
  const { stdout } = await exec("git", ["merge-base", "HEAD", baseBranch], {
    cwd: workspaceRoot,
  });
  return stdout.trim();
}

/**
 * Raw `git diff --name-status <merge-base> -- .` output.
 * Used as the cache key so we only call the API when the branch diff changes.
 */
export async function getRawBranchDiff(
  workspaceRoot: string,
  baseBranch: string
): Promise<string> {
  const base = await mergeBase(workspaceRoot, baseBranch);
  const { stdout } = await exec(
    "git",
    ["diff", "--name-status", base, "--", "."],
    { cwd: workspaceRoot }
  );
  return stdout;
}

/**
 * Parsed ChangedFile[] for the entire branch vs merge-base with baseBranch.
 *
 * Merge-base (not HEAD): captures the full branch diff, matching what CI/CD
 * sees at PR time. A developer with 5 commits on a feature branch would
 * otherwise see only the last commit's delta.
 */
export async function getBranchChangedFiles(
  workspaceRoot: string,
  baseBranch: string
): Promise<ChangedFile[]> {
  const raw = await getRawBranchDiff(workspaceRoot, baseBranch);
  return parseDiffOutput(raw);
}
