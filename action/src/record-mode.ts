/**
 * `mode: record` entrypoint — runs on push-to-main / release / post-deploy.
 *
 * Responsibilities per docs/plans/attribution-engine.md §4.2:
 *   1. Parse .optimis.yml (v1 schema).
 *   2. Determine services touched from changed files (or override input).
 *   3. Parse terraform plan JSON (optional) → iac_changes.
 *   4. POST deploy manifest to /v1/ingest/deploy.
 *
 * Tag injection (§4.2 step 3) is documented for Terraform users via the
 * `action/terraform-module/` drop-in; we do not mutate Terraform state here.
 */
import * as core from "@actions/core";
import * as github from "@actions/github";
import { getChangedFiles } from "./diff-parser";
import { loadOptimisConfig, servicesTouchedByChanges } from "./optimis-config";
import { parseTerraformPlan, IacChange } from "./terraform-plan";
import { postDeploy, DeployManifest, DeployedResource } from "./api-client";

export async function runRecordMode(): Promise<void> {
  const apiUrl = core.getInput("api_url", { required: true });
  const apiKey = core.getInput("api_key", { required: true });
  const configPath = core.getInput("optimis_config") || ".optimis.yml";
  const tfPlanJson = core.getInput("terraform_plan_json");
  const deployedResourcesJson = core.getInput("deployed_resources_json");
  const injectTags = (core.getInput("inject_tags") || "true").toLowerCase() === "true";

  const ctx = github.context;
  const repo = `${ctx.repo.owner}/${ctx.repo.repo}`;
  const commitSha = ctx.sha;
  const branch = (ctx.ref || "").replace(/^refs\/heads\//, "") || "main";
  const deployedAt = new Date().toISOString();

  core.info(`Record mode — ${repo} @ ${commitSha.slice(0, 7)} on ${branch}`);

  // 1. Commit metadata
  const author = (ctx.payload.head_commit?.author?.name as string | undefined)
    || (ctx.payload.pusher?.name as string | undefined)
    || ctx.actor;
  const authorEmail = (ctx.payload.head_commit?.author?.email as string | undefined) || null;
  const message = (ctx.payload.head_commit?.message as string | undefined) || "";

  // 2. Services touched
  let services_touched: string[] = [];
  const config = loadOptimisConfig(configPath);
  if (config) {
    // Best-effort: for push events we can diff HEAD~1..HEAD. This is cheap and
    // good enough; if it fails we just record an empty touched list.
    try {
      const changedFiles = getChangedFiles(`${commitSha}~1`, commitSha);
      services_touched = servicesTouchedByChanges(changedFiles.map(f => f.path), config);
    } catch (err) {
      core.warning(`Could not diff commit range: ${(err as Error).message}`);
    }
  } else {
    core.warning(`${configPath} not found — services_touched will be empty.`);
  }

  // 3. IaC changes
  let iacChanges: IacChange[] = [];
  if (tfPlanJson) {
    try {
      iacChanges = parseTerraformPlan(tfPlanJson);
      core.info(`Parsed ${iacChanges.length} IaC changes from terraform plan`);
    } catch (err) {
      core.warning(`Terraform plan parse failed: ${(err as Error).message}`);
    }
  }

  // 4. Deployed resources override
  let deployedResources: DeployedResource[] = [];
  if (deployedResourcesJson) {
    try {
      deployedResources = JSON.parse(deployedResourcesJson) as DeployedResource[];
    } catch (err) {
      core.setFailed(`deployed_resources_json is not valid JSON: ${(err as Error).message}`);
      return;
    }
  }

  // 5. Build + POST manifest
  const manifest: DeployManifest = {
    commit_sha: commitSha,
    repo,
    branch,
    pr_number: null,
    deployed_at: deployedAt,
    author,
    author_email: authorEmail,
    message,
    services_touched,
    iac_changes: iacChanges,
    deployed_resources: deployedResources,
    tags_applied: injectTags,
  };

  core.info(`POST /v1/ingest/deploy — ${services_touched.length} services, ${iacChanges.length} IaC changes`);
  const result = await postDeploy(apiUrl, apiKey, manifest);

  core.setOutput("deploy_id", result.deploy_id);
  core.setOutput("bucket_a_estimate_usd", result.bucket_a_estimate_usd.toString());
  core.setOutput("tags_applied", result.tags_applied ? "true" : "false");
  core.info(
    `Deploy ${result.deploy_id} recorded. Bucket-A estimate: $${result.bucket_a_estimate_usd.toFixed(2)}/mo`
  );
}
