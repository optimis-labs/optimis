"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type CommitWithChange, type PREstimate } from "@/lib/api";
import { fmt$, fmtDate } from "@/lib/utils";
import {
  CheckCircle,
  XCircle,
  ExternalLink,
  X,
  Layers,
  GitCommit,
} from "lucide-react";

interface Props {
  estimate: PREstimate | null;
  onClose: () => void;
}

interface ServiceBreakdown {
  service_id: string;
  change_type: string;
  delta_usd: number;
  files: number;
}

export function PRDetailDrawer({ estimate, onClose }: Props) {
  const [commits, setCommits] = useState<CommitWithChange[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!estimate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [estimate, onClose]);

  useEffect(() => {
    if (!estimate) {
      setCommits([]);
      return;
    }
    setLoading(true);
    setError(null);
    api.commits
      .list({ repo: estimate.repo })
      .then((rows) => setCommits(rows.filter((r) => r.pr_number === estimate.pr_number)))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [estimate]);

  const breakdown = useMemo<ServiceBreakdown[]>(() => {
    const map = new Map<string, ServiceBreakdown>();
    for (const c of commits) {
      const row = map.get(c.service_id) ?? {
        service_id: c.service_id,
        change_type: c.change_type,
        delta_usd: 0,
        files: 0,
      };
      row.delta_usd += c.estimated_delta_usd ?? 0;
      row.files += c.files_changed.length;
      map.set(c.service_id, row);
    }
    return Array.from(map.values()).sort((a, b) => Math.abs(b.delta_usd) - Math.abs(a.delta_usd));
  }, [commits]);

  if (!estimate) return null;

  const githubUrl = `https://github.com/${estimate.repo}/pull/${estimate.pr_number}`;
  const totalDelta = estimate.total_delta_usd ?? 0;
  const isReduction = totalDelta < 0;

  return (
    <>
      <div
        className="fixed inset-0 bg-background/60 backdrop-blur-sm z-40 animate-fade-in"
        onClick={onClose}
      />
      <aside className="fixed top-0 right-0 bottom-0 w-full max-w-[560px] bg-card border-l border-border z-50 overflow-y-auto animate-slide-in-right shadow-2xl">
        <div className="h-px bg-gradient-to-r from-primary/70 via-accent-secondary/30 to-transparent" />

        <div className="sticky top-0 bg-card/95 backdrop-blur border-b border-border px-6 py-4 flex items-start justify-between gap-4 z-10">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="h-px w-4 bg-gradient-to-r from-primary to-accent-secondary" />
              <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">
                PR Detail
              </span>
            </div>
            <h2 className="text-lg font-semibold text-foreground truncate">
              {estimate.pr_title ?? `PR #${estimate.pr_number}`}
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5 font-mono truncate">
              {estimate.repo} <span className="mx-1 text-border">·</span>
              <span className="text-primary/60">#{estimate.pr_number}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors rounded-[var(--radius-sm)] hover:bg-muted shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-2 gap-3">
            <div
              className={`rounded-[var(--radius)] border p-4 relative overflow-hidden ${
                isReduction
                  ? "bg-emerald-500/5 border-emerald-500/30 card-glow"
                  : totalDelta > 0
                  ? "bg-destructive/5 border-destructive/20"
                  : "bg-muted/30 border-border"
              }`}
            >
              {isReduction && (
                <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/10 via-transparent to-transparent pointer-events-none" />
              )}
              <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest mb-2">
                {isReduction ? "Cost Reduction" : "Estimated Δ"}
              </p>
              <p
                className={`text-2xl font-extrabold font-mono ${
                  isReduction
                    ? "text-emerald-400 drop-shadow-[0_0_12px_rgba(16,185,129,0.45)]"
                    : totalDelta > 0
                    ? "text-red-400"
                    : "text-foreground"
                }`}
              >
                {totalDelta > 0 ? "+" : ""}
                {fmt$(totalDelta, 0)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1 font-mono">per month</p>
            </div>

            <div className="bg-muted/30 rounded-[var(--radius)] border border-border p-4">
              <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest mb-2">
                Cost Gate
              </p>
              {estimate.gate_status === "pass" ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-primary font-medium bg-primary/10 border border-primary/20 px-2.5 py-1 rounded-[var(--radius-sm)]">
                  <CheckCircle className="h-3.5 w-3.5" /> Pass
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-red-400 font-medium bg-destructive/10 border border-destructive/20 px-2.5 py-1 rounded-[var(--radius-sm)]">
                  <XCircle className="h-3.5 w-3.5" /> Fail
                </span>
              )}
              <p className="text-[10px] text-muted-foreground mt-2 font-mono">
                {fmtDate(estimate.estimated_at)}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2 mb-3">
              <Layers className="h-3.5 w-3.5 text-primary" />
              <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">
                Per-Service Breakdown
              </span>
            </div>

            {loading ? (
              <p className="text-sm text-muted-foreground font-mono animate-pulse">Loading attribution…</p>
            ) : error ? (
              <p className="text-sm text-red-400 font-mono">✗ {error}</p>
            ) : breakdown.length === 0 ? (
              <p className="text-sm text-muted-foreground font-mono italic">
                No per-service attribution recorded for this PR yet.
              </p>
            ) : (
              <div className="bg-muted/20 rounded-[var(--radius)] border border-border overflow-hidden">
                {breakdown.map((b, i) => {
                  const reduction = b.delta_usd < 0;
                  return (
                    <div
                      key={b.service_id}
                      className={`flex items-center justify-between px-4 py-3 ${
                        i !== breakdown.length - 1 ? "border-b border-border" : ""
                      } ${reduction ? "bg-emerald-500/[0.04]" : ""}`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{b.service_id}</p>
                        <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest mt-0.5">
                          {b.change_type} <span className="mx-1 text-border">·</span> {b.files} files
                        </p>
                      </div>
                      <span
                        className={`text-sm font-mono font-semibold shrink-0 ml-3 ${
                          reduction
                            ? "text-emerald-400 drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                            : b.delta_usd > 0
                            ? "text-red-400"
                            : "text-muted-foreground"
                        }`}
                      >
                        {b.delta_usd > 0 ? "+" : ""}
                        {fmt$(b.delta_usd, 0)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {commits.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <GitCommit className="h-3.5 w-3.5 text-primary" />
                <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">
                  Commits ({commits.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {commits.slice(0, 6).map((c) => (
                  <div
                    key={`${c.sha}-${c.service_id}`}
                    className="flex items-center gap-3 text-xs font-mono text-muted-foreground px-3 py-2 bg-muted/20 rounded-[var(--radius-sm)] border border-border"
                  >
                    <span className="text-primary/70 shrink-0">{c.sha.slice(0, 7)}</span>
                    <span className="truncate flex-1 text-foreground/80">{c.message.split("\n")[0]}</span>
                    <span className="text-muted-foreground/70 shrink-0">{c.author}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 w-full px-4 py-3 bg-primary/10 border border-primary/30 text-primary hover:bg-primary/15 hover:shadow-[0_0_20px_rgba(34,197,94,0.25)] rounded-[var(--radius-sm)] text-sm font-medium font-mono uppercase tracking-wider transition-all"
          >
            View on GitHub <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </aside>
    </>
  );
}
