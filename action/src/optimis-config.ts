/**
 * Loader + validator for the v1 .optimis.yml schema used by record mode.
 *
 * Matches api/app/schemas/optimis_config.py and .optimis.yml.example at repo root.
 * Kept separate from the legacy service-mapper.ts so preview mode is untouched.
 */
import * as fs from "fs";
import * as yaml from "js-yaml";

export interface ServiceAwsMap {
  ecs_services?: string[];
  rds_instances?: string[];
  lambda_functions?: string[];
  s3_buckets?: string[];
  sqs_queues?: string[];
  tags_match?: Record<string, string>[];
}

export interface ServiceConfig {
  paths: string[];
  aws?: ServiceAwsMap;
}

export interface OptimisConfigV1 {
  version: 1;
  services: Record<string, ServiceConfig>;
  attribution?: {
    threshold_alert_usd?: number;
    organic_bucket_label?: string;
    confidence_floor?: "low" | "medium" | "high";
  };
  infrastructure?: {
    iac_tool?: "terraform" | "cdk" | "pulumi" | "none";
    terraform_plan_artifact?: string;
  };
}

export class OptimisConfigError extends Error {}

export function loadOptimisConfig(configPath: string): OptimisConfigV1 | null {
  if (!fs.existsSync(configPath)) return null;
  const parsed = yaml.load(fs.readFileSync(configPath, "utf8")) as any;

  if (!parsed || typeof parsed !== "object") {
    throw new OptimisConfigError(`${configPath} did not parse to an object`);
  }
  if (parsed.version !== 1) {
    throw new OptimisConfigError(
      `${configPath}: unsupported version ${parsed.version} (expected 1)`
    );
  }
  if (!parsed.services || typeof parsed.services !== "object" || Array.isArray(parsed.services)) {
    throw new OptimisConfigError(`${configPath}: 'services' must be an object map`);
  }
  for (const [sid, svc] of Object.entries(parsed.services)) {
    if (!svc || typeof svc !== "object") {
      throw new OptimisConfigError(`services.${sid} must be an object`);
    }
    const paths = (svc as any).paths;
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new OptimisConfigError(`services.${sid}.paths must be a non-empty array`);
    }
  }
  return parsed as OptimisConfigV1;
}

/**
 * Match changed files to services by glob-prefix (same logic the preview mode
 * uses, just against the v1 object-shaped services map).
 */
export function servicesTouchedByChanges(
  changedPaths: string[],
  config: OptimisConfigV1
): string[] {
  const hit = new Set<string>();
  for (const [sid, svc] of Object.entries(config.services)) {
    for (const pattern of svc.paths) {
      const prefix = pattern.replace(/\*\*/g, "").replace(/\*/g, "");
      if (changedPaths.some(p => p.startsWith(prefix))) {
        hit.add(sid);
        break;
      }
    }
  }
  return Array.from(hit).sort();
}
