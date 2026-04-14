import * as vscode from "vscode";
import type { EstimatePreviewResponse } from "./api-client";

export function createStatusBar(ctx: vscode.ExtensionContext): vscode.StatusBarItem {
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  bar.command = "optimis.openDashboard";
  bar.hide();
  ctx.subscriptions.push(bar);
  return bar;
}

function formatUsd(n: number): string {
  const sign = n >= 0 ? "+" : "-";
  const abs = Math.abs(n);
  if (abs < 1) return `${sign}$${abs.toFixed(2)}/mo`;
  if (abs < 100) return `${sign}$${abs.toFixed(1)}/mo`;
  return `${sign}$${Math.round(abs)}/mo`;
}

export function updateStatusBar(
  bar: vscode.StatusBarItem,
  res: EstimatePreviewResponse
): void {
  if (res.services.length === 0 || res.total_delta_usd === 0) {
    bar.text = "$(check) Optimis: no cost impact";
    bar.backgroundColor = undefined;
    bar.tooltip = "No services affected by current branch diff.";
    bar.show();
    return;
  }

  const label = formatUsd(res.total_delta_usd);
  const count =
    res.services.length === 1 ? res.services[0].service_name : `${res.services.length} services`;
  bar.text = `$(graph) ${label}  ${count}`;

  if (res.gate_status === "fail") {
    bar.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
  } else {
    bar.backgroundColor = undefined;
  }

  bar.tooltip = `Optimis estimate (${res.gate_status}). Hover a changed file for details, or click to open the dashboard.`;
  bar.show();
}
