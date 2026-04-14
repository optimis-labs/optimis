import * as vscode from "vscode";
import type { ServiceEstimate } from "./api-client";

function formatUsd(n: number): string {
  const sign = n >= 0 ? "+" : "-";
  const abs = Math.abs(n);
  return `${sign}$${abs.toFixed(2)}/mo`;
}

export function buildHover(services: ServiceEstimate[] | undefined): vscode.Hover | null {
  if (!services || services.length === 0) return null;

  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = true;
  md.supportThemeIcons = true;

  md.appendMarkdown(`**Optimis cost estimate**\n\n`);
  md.appendMarkdown(`| Service | Delta | Confidence | Method |\n`);
  md.appendMarkdown(`|---|---:|---|---|\n`);

  for (const s of services) {
    const args = encodeURIComponent(JSON.stringify([s.service_id]));
    const link = `[${s.service_name}](command:optimis.openDashboard?${args})`;
    md.appendMarkdown(
      `| ${link} | ${formatUsd(s.delta_usd)} | ${s.confidence} | ${s.method} |\n`
    );
  }

  return new vscode.Hover(md);
}
