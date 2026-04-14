/**
 * Classify a file path into a change category.
 *
 * Ported from action/src/diff-parser.ts — keep in sync manually so IDE and
 * CI/CD estimates match. The backend's estimate_services() re-classifies on
 * its own, but sending a classification lets us render nicer status bar text
 * without waiting for the response.
 */
export type ChangeType = "infra" | "application" | "config" | "other";

export function classifyFile(path: string): ChangeType {
  const infraExts = [".tf", ".hcl"];
  const infraDirs = ["infra/", "terraform/", "k8s/", "helm/", "deploy/"];
  const configFiles = [".yml", ".yaml", ".json", ".toml", ".env"];
  const appExts = [".py", ".ts", ".js", ".go", ".java", ".rs", ".rb", ".php"];

  const lower = path.toLowerCase();
  if (infraExts.some((e) => lower.endsWith(e)) || infraDirs.some((d) => lower.includes(d))) {
    return "infra";
  }
  if (appExts.some((e) => lower.endsWith(e))) return "application";
  if (configFiles.some((e) => lower.endsWith(e))) return "config";
  return "other";
}
