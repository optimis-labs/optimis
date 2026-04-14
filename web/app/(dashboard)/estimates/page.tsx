"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, type PREstimate } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { fmt$, fmtDate } from "@/lib/utils";
import { CheckCircle, XCircle, MessageSquare, FileText, RefreshCw } from "lucide-react";
import { PRDetailDrawer } from "@/components/pr-detail-drawer";

const POLL_INTERVAL_MS = 30_000;

export default function EstimatesPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading PR estimates…</div>}>
      <EstimatesPageContent />
    </Suspense>
  );
}

function EstimatesPageContent() {
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [estimates, setEstimates] = useState<PREstimate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<PREstimate | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!selectedRepo || !accessToken) return;
      if (inFlight.current) return;
      inFlight.current = true;
      if (opts.silent) setRefreshing(true);
      else setLoading(true);
      try {
        const rows = await api.estimates.list(selectedRepo);
        setEstimates(rows);
        setLastRefresh(new Date());
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        inFlight.current = false;
        if (opts.silent) setRefreshing(false);
        else setLoading(false);
      }
    },
    [selectedRepo, accessToken],
  );

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken || !selectedRepo) {
      setEstimates([]);
      setLoading(false);
      return;
    }
    void load();
  }, [authLoading, accessToken, selectedRepo, load]);

  useEffect(() => {
    if (!selectedRepo || !accessToken) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [selectedRepo, accessToken, load]);

  const pass = estimates.filter(e => e.gate_status === "pass").length;
  const fail = estimates.filter(e => e.gate_status === "fail").length;

  return (
    <div className="p-8 max-w-[1400px]">
      <div className="mb-8 animate-fade-in-up stagger-1">
        <div className="flex items-center gap-2 mb-1">
          <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
          <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Estimates</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight">PR Impact Log</h1>
            <p className="text-sm text-muted-foreground mt-1 font-mono">Cost delta per pull request</p>
          </div>
          {selectedRepo && (
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span className={`h-1.5 w-1.5 rounded-full ${refreshing ? "bg-primary animate-pulse" : "bg-primary/40"}`} />
              <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin text-primary" : ""}`} />
              <span>
                {lastRefresh ? `Live · ${fmtDate(lastRefresh.toISOString())}` : "Live · 30s"}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-2 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">PRs Analyzed</p>
            <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <FileText className="h-3.5 w-3.5 text-primary" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-primary glow-text font-mono">{estimates.length}</p>
        </div>

        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-3 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-emerald-500/40 via-transparent to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Gate Passed</p>
            <div className="h-7 w-7 bg-emerald-500/10 border border-emerald-500/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-emerald-400">{pass}</p>
        </div>

        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-4 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-destructive/40 via-transparent to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Gate Failed</p>
            <div className="h-7 w-7 bg-destructive/10 border border-destructive/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-red-400">{fail}</p>
        </div>
      </div>

      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">
          ✗ {error}
        </div>
      )}

      {!selectedRepo && !authLoading ? (
        <div className="text-muted-foreground text-sm font-mono">Select a repo to load PR history.</div>
      ) : authLoading || loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading PR estimates…</div>
      ) : (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-5 relative">
          <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />

          <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Pull Requests</span>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Pull Request</th>
                <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Est. Δ/mo</th>
                <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Actual Δ/mo</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Gate</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Comment</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Date</th>
              </tr>
            </thead>
            <tbody>
              {estimates.map((e, i) => {
                const reduction = e.total_delta_usd != null && e.total_delta_usd < 0;
                const actualReduction = e.actual_delta_usd != null && e.actual_delta_usd < 0;
                return (
                <tr
                  key={e.id}
                  onClick={() => setSelected(e)}
                  className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(i + 1, 8)} cursor-pointer ${reduction ? "bg-emerald-500/[0.035]" : ""}`}
                >
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-foreground">{e.pr_title ?? e.repo}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                      {e.repo} <span className="mx-1 text-border">·</span> PR <span className="text-primary/60">#{e.pr_number}</span>
                    </p>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {e.total_delta_usd != null ? (
                      <span className={`text-sm font-mono font-semibold ${e.total_delta_usd > 0 ? "text-red-400" : "text-emerald-400 glow-text-emerald"}`}>
                        {e.total_delta_usd > 0 ? "+" : ""}{fmt$(e.total_delta_usd, 0)}
                      </span>
                    ) : <span className="text-muted-foreground font-mono">—</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {e.actual_delta_usd != null ? (
                      <span className={`text-sm font-mono font-semibold ${e.actual_delta_usd > 0 ? "text-red-400" : "text-emerald-400 glow-text-emerald"}`}>
                        {actualReduction ? "" : e.actual_delta_usd > 0 ? "+" : ""}{fmt$(e.actual_delta_usd, 0)}
                      </span>
                    ) : <span className="text-muted-foreground text-sm font-mono italic">pending</span>}
                  </td>
                  <td className="px-6 py-4">
                    {e.gate_status === "pass" ? (
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-primary font-medium bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-[var(--radius-sm)]">
                        <CheckCircle className="h-3 w-3" /> Pass
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-red-400 font-medium bg-destructive/10 border border-destructive/20 px-2 py-0.5 rounded-[var(--radius-sm)]">
                        <XCircle className="h-3 w-3" /> Fail
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {e.comment_posted ? (
                      <span className="flex items-center gap-1.5 text-primary/60 text-xs font-mono">
                        <MessageSquare className="h-3.5 w-3.5" /> Posted
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-xs font-mono">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm text-muted-foreground font-mono">
                    {fmtDate(e.estimated_at)}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          {estimates.length === 0 && (
            <p className="text-center text-muted-foreground text-sm py-12 font-mono">No PR estimates yet.</p>
          )}
        </div>
      )}

      <PRDetailDrawer estimate={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
