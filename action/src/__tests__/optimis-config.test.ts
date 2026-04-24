/**
 * Smoke tests for the v1 .optimis.yml loader. Runs via:
 *   cd action && npx tsx --test src/__tests__/optimis-config.test.ts
 *
 * Not wired into the build — manual invocation for now (Sprint 1 scope).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { loadOptimisConfig, servicesTouchedByChanges, OptimisConfigError } from "../optimis-config";

function writeTmp(contents: string): string {
  const p = path.join(os.tmpdir(), `optimis-${Date.now()}-${Math.random()}.yml`);
  fs.writeFileSync(p, contents);
  return p;
}

test("loadOptimisConfig parses v1 schema", () => {
  const p = writeTmp(`
version: 1
services:
  api-service:
    paths: ["services/api/**"]
    aws:
      ecs_services: ["api-prod"]
  worker:
    paths: ["services/worker/**"]
`);
  const cfg = loadOptimisConfig(p);
  assert.ok(cfg);
  assert.equal(cfg!.version, 1);
  assert.deepEqual(Object.keys(cfg!.services).sort(), ["api-service", "worker"]);
});

test("loadOptimisConfig returns null when file missing", () => {
  const cfg = loadOptimisConfig(path.join(os.tmpdir(), "does-not-exist.yml"));
  assert.equal(cfg, null);
});

test("loadOptimisConfig rejects wrong version", () => {
  const p = writeTmp(`version: 2\nservices: {api: {paths: ["x/"]}}`);
  assert.throws(() => loadOptimisConfig(p), OptimisConfigError);
});

test("loadOptimisConfig rejects array-shaped services", () => {
  const p = writeTmp(`version: 1\nservices: [{id: a, paths: ["x/"]}]`);
  assert.throws(() => loadOptimisConfig(p), OptimisConfigError);
});

test("servicesTouchedByChanges matches path prefixes", () => {
  const cfg = {
    version: 1 as const,
    services: {
      api: { paths: ["services/api/**"] },
      worker: { paths: ["services/worker/**"] },
    },
  };
  const touched = servicesTouchedByChanges(
    ["services/api/handler.py", "docs/README.md"],
    cfg
  );
  assert.deepEqual(touched, ["api"]);
});
