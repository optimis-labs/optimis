import { execSync } from "child_process";

export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
}

/**
 * Get changed files between two git refs using `git diff --name-status`.
 */
export function getChangedFiles(base: string, head: string): ChangedFile[] {
  try {
    const output = execSync(`git diff --name-status ${base}...${head}`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });

    return output
      .split("\n")
      .filter(Boolean)
      .map(line => {
        const [statusCode, ...pathParts] = line.split("\t");
        const filePath = pathParts[pathParts.length - 1];
        let status: ChangedFile["status"] = "modified";
        if (statusCode.startsWith("A")) status = "added";
        else if (statusCode.startsWith("D")) status = "deleted";
        else if (statusCode.startsWith("R")) status = "renamed";
        return { path: filePath, status };
      });
  } catch {
    // Fallback: return empty if git not available (e.g. in test context)
    return [];
  }
}

/**
 * Classify a file path into a change category.
 */
export function classifyFile(path: string): "infra" | "application" | "config" | "other" {
  const infraExts = [".tf", ".hcl"];
  const infraDirs = ["infra/", "terraform/", "k8s/", "helm/", "deploy/"];
  const configFiles = [".yml", ".yaml", ".json", ".toml", ".env"];
  const appExts = [".py", ".ts", ".js", ".go", ".java", ".rs", ".rb", ".php"];

  const lower = path.toLowerCase();
  if (infraExts.some(e => lower.endsWith(e)) || infraDirs.some(d => lower.includes(d))) {
    return "infra";
  }
  if (appExts.some(e => lower.endsWith(e))) return "application";
  if (configFiles.some(e => lower.endsWith(e))) return "config";
  return "other";
}
