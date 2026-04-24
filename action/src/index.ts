import * as core from "@actions/core";
import * as github from "@actions/github";
import { getChangedFiles, classifyFile } from "./diff-parser";
import { loadConfig, mapFilesToServices } from "./service-mapper";
import { postEstimate } from "./api-client";
import { formatComment } from "./comment-formatter";
import { runRecordMode } from "./record-mode";

async function runPreviewMode(): Promise<void> {
  const apiUrl = core.getInput("api_url", { required: true });
  const apiKey = core.getInput("api_key", { required: true });
  const thresholdPct = parseFloat(core.getInput("threshold_pct") || "10");
  const configPath = core.getInput("optimis_config") || ".optimis.yml";

  const ctx = github.context;
  const pr = ctx.payload.pull_request;
  if (!pr) {
    core.setFailed("preview mode only runs on pull_request events.");
    return;
  }

  const baseSha: string = pr.base.sha;
  const headSha: string = pr.head.sha;
  const prNumber: number = pr.number;
  const repo = `${ctx.repo.owner}/${ctx.repo.repo}`;

  core.info(`Analyzing PR #${prNumber} — ${repo}`);
  core.info(`Base: ${baseSha.slice(0, 7)}  Head: ${headSha.slice(0, 7)}`);

  const changedFiles = getChangedFiles(baseSha, headSha);
  core.info(`Changed files: ${changedFiles.length}`);

  if (changedFiles.length === 0) {
    core.info("No changed files detected. Skipping estimate.");
    core.setOutput("gate_status", "pass");
    core.setOutput("total_delta_usd", "0");
    return;
  }

  const config = loadConfig(configPath);
  let filesPayload: { path: string; change_type: string }[];

  if (config) {
    const serviceMap = mapFilesToServices(changedFiles.map(f => f.path), config);
    if (serviceMap.size === 0) {
      core.info("No service paths matched. Sending all changed files.");
    }
    filesPayload = changedFiles.map(f => ({
      path: f.path,
      change_type: classifyFile(f.path),
    }));
  } else {
    core.info(".optimis.yml not found — sending all changed files to API for service matching.");
    filesPayload = changedFiles.map(f => ({
      path: f.path,
      change_type: classifyFile(f.path),
    }));
  }

  core.info("Calling Optimis estimation API…");
  const result = await postEstimate(apiUrl, apiKey, {
    repo,
    pr_number: prNumber,
    base_sha: baseSha,
    head_sha: headSha,
    changed_files: filesPayload,
    threshold_pct: thresholdPct,
  });

  core.info(`Total delta: $${result.total_delta_usd.toFixed(2)}/mo — Gate: ${result.gate_status}`);

  const token = process.env.GITHUB_TOKEN;
  if (token) {
    const octokit = github.getOctokit(token);
    const body = formatComment(result);

    const comments = await octokit.rest.issues.listComments({
      owner: ctx.repo.owner,
      repo: ctx.repo.repo,
      issue_number: prNumber,
    });

    const existing = comments.data.find(c =>
      c.body?.includes("Optimis — PR Cost Impact") && c.user?.type === "Bot"
    );

    if (existing) {
      await octokit.rest.issues.updateComment({
        owner: ctx.repo.owner,
        repo: ctx.repo.repo,
        comment_id: existing.id,
        body,
      });
      core.info("Updated existing PR comment.");
    } else {
      await octokit.rest.issues.createComment({
        owner: ctx.repo.owner,
        repo: ctx.repo.repo,
        issue_number: prNumber,
        body,
      });
      core.info("Posted new PR comment.");
    }
  } else {
    core.warning("GITHUB_TOKEN not set — skipping PR comment.");
  }

  core.setOutput("total_delta_usd", result.total_delta_usd.toString());
  core.setOutput("gate_status", result.gate_status);

  if (result.gate_status === "fail") {
    core.setFailed(
      `Optimis gate failed: estimated +$${result.total_delta_usd.toFixed(0)}/mo exceeds threshold (${thresholdPct}%). Review cost impact before merging.`
    );
  }
}

async function run(): Promise<void> {
  // Default to preview for back-compat with existing workflows.
  const mode = (core.getInput("mode") || "preview").toLowerCase();
  if (mode === "record") {
    await runRecordMode();
  } else if (mode === "preview") {
    await runPreviewMode();
  } else {
    core.setFailed(`Unknown mode '${mode}'. Use 'preview' or 'record'.`);
  }
}

run().catch(err => {
  core.setFailed(`Unexpected error: ${err.message}`);
});
