import * as fs from "fs";
import * as yaml from "js-yaml";

export interface CostcastConfig {
  services: {
    id: string;
    name?: string;
    paths: string[];
  }[];
  threshold_pct?: number;
}

export interface ServiceMatch {
  service_id: string;
  matched_paths: string[];
}

export function loadConfig(configPath: string): CostcastConfig | null {
  if (!fs.existsSync(configPath)) return null;
  return yaml.load(fs.readFileSync(configPath, "utf8")) as CostcastConfig;
}

export function mapFilesToServices(
  filePaths: string[],
  config: CostcastConfig
): Map<string, string[]> {
  const result = new Map<string, string[]>();

  for (const svc of config.services) {
    const matched = filePaths.filter(fp =>
      svc.paths.some(pattern => {
        const prefix = pattern.replace(/\*\*/g, "").replace(/\*/g, "");
        return fp.startsWith(prefix);
      })
    );
    if (matched.length > 0) {
      result.set(svc.id, matched);
    }
  }

  return result;
}
