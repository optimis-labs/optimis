"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, type CommitWithChange } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { fmt$, fmtDate } from "@/lib/utils";
import { TrendingDown, TrendingUp, GitCommit } from "lucide-react";

const CONFIDENCE_COLORS: Record<string, string> = {
  high: "bg-primary/10 text-primary border border-primary/20",
  medium: "bg-warning/10 text-warning border border-warning/20",
  low: "bg-secondary text-muted-foreground border border-border",
};

const CHANGE_TYPE_COLORS: Record<string, string> = {
  infra: "bg-primary/10 text-primary border border-primary/20",
  application: "bg-sky-500/10 text-sky-400 border border-sky-500/20",
  config: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  mixed: "bg-warning/10 text-warning border border-warning/20",
};

function displayServiceId(serviceId: string) {
  return serviceId.split("::").at(-1) ?? serviceId;
}

export default function CommitsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading commits…</div>}>
      <CommitsPageContent />
    </Suspense>
  );
}

function CommitsPageContent() {
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [commits, setCommits] = useState<CommitWithChange[]>([]);
  const [serviceFilter, setServiceFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken) {
      setCommits([]);
      setLoading(false);
      return;
    }
    if (!selectedRepo) {
      setCommits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    api.commits.list({ repo: selectedRepo })
      .then(setCommits)
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [authLoading, accessToken, selectedRepo]);

  const services = Array.from(new Set(commits.map(c => c.service_id)));
  const filtered = serviceFilter ? commits.filter(c => c.service_id === serviceFilter) : commits;

  return (
    <div className="p-8 max-w-[1400px]">
      <div className="mb-8 animate-fade-in-up stagger-1">
        <div className="flex items-center gap-2 mb-1">
          <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
          <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Attribution</span>
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Commit Attribution</h1>
        <p className="text-sm text-muted-foreground mt-1 font-mono">Every commit linked to cost impact</p>
      </div>

      <div className="flex items-center gap-4 mb-6 animate-fade-in-up stagger-2">
        <select
          value={serviceFilter}
          onChange={e => setServiceFilter(e.target.value)}
          className="px-3 py-2 rounded-[var(--radius-sm)] border border-border text-sm bg-card text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/30 transition-colors"
        >
          <option value="">All services</option>
          {services.map(s => (
            <option key={s} value={s}>{displayServiceId(s)}</option>
          ))}
        </select>
        <span className="text-[10px] text-muted-foreground font-mono">{filtered.length} commits</span>
      </div>

      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">
          ✗ {error}
        </div>
      )}

      {!selectedRepo && !authLoading ? (
        <div className="text-muted-foreground text-sm font-mono">Select a repo to load commit history.</div>
      ) : authLoading || loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading commits…</div>
      ) : (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-3 relative">
          <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />

          <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center gap-2">
            <GitCommit className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Commit Log</span>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Commit</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Service</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Type</th>
                <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Δ Cost/mo</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Confidence</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Merged</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c, i) => (
                <tr key={`${c.sha}-${c.service_id}`} className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(i + 1, 8)}`}>
                  <td className="px-6 py-4 max-w-xs">
                    <p className="text-sm font-medium text-foreground truncate">{c.message}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      <span className="font-mono text-primary/60">{c.sha.slice(0, 7)}</span>
                      <span className="mx-1.5 text-border">·</span>
                      {c.author}
                      {c.pr_number && <span className="ml-1.5 text-primary/50 font-mono">PR #{c.pr_number}</span>}
                    </p>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-sm text-secondary-foreground font-mono">{displayServiceId(c.service_id)}</span>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-mono font-medium uppercase tracking-wider ${CHANGE_TYPE_COLORS[c.change_type] ?? "bg-secondary text-muted-foreground border border-border"}`}>
                      {c.change_type}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {c.estimated_delta_usd != null ? (
                      <span className={`inline-flex items-center gap-1 text-sm font-mono font-semibold ${c.estimated_delta_usd > 0 ? "text-red-400" : "text-primary glow-text-subtle"}`}>
                        {c.estimated_delta_usd > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                        {fmt$(Math.abs(c.estimated_delta_usd))}
                      </span>
                    ) : <span className="text-muted-foreground font-mono">—</span>}
                  </td>
                  <td className="px-6 py-4">
                    {c.confidence ? (
                      <span className={`inline-flex px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-mono font-medium uppercase tracking-wider ${CONFIDENCE_COLORS[c.confidence] ?? "bg-secondary text-muted-foreground border border-border"}`}>
                        {c.confidence}
                      </span>
                    ) : <span className="text-muted-foreground font-mono">—</span>}
                  </td>
                  <td className="px-6 py-4 text-sm text-muted-foreground font-mono">
                    {c.merged_at ? fmtDate(c.merged_at) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <p className="text-center text-muted-foreground text-sm py-12 font-mono">No commits found.</p>
          )}
        </div>
      )}
    </div>
  );
}
