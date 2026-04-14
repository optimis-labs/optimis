"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, type ConnectedRepo, type PREstimate, type ServiceCostSummary } from "@/lib/api";
import { fmt$, fmtDate, fmtPct } from "@/lib/utils";
import { Sparkline } from "@/components/sparkline";
import { useAuth } from "@/components/auth-provider";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  DollarSign,
  Server,
  AlertTriangle,
  DatabaseZap,
  GitBranch,
  XCircle,
  Zap,
  ArrowRight,
} from "lucide-react";

function TrendBadge({ pct }: { pct: number }) {
  if (Math.abs(pct) < 1) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground text-xs font-mono">
        <Minus className="h-3 w-3" /> {fmtPct(pct)}
      </span>
    );
  }
  if (pct > 0) {
    return (
      <span className="inline-flex items-center gap-1 text-red-400 text-xs font-mono">
        <TrendingUp className="h-3 w-3" /> {fmtPct(pct)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-primary text-xs font-mono">
      <TrendingDown className="h-3 w-3" /> {fmtPct(pct)}
    </span>
  );
}

function ServiceRow({ s, idx, selectedRepo }: { s: ServiceCostSummary; idx: number; selectedRepo: string | null }) {
  const detailHref = selectedRepo
    ? `/services/${encodeURIComponent(s.service_id)}?repo=${encodeURIComponent(selectedRepo)}`
    : `/services/${encodeURIComponent(s.service_id)}`;
  return (
    <tr className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(idx + 1, 8)}`}>
      <td className="px-6 py-4">
        <Link href={detailHref} className="font-medium text-foreground hover:text-primary transition-colors">
          {s.service_name}
        </Link>
        <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">{s.team}</p>
      </td>
      <td className="px-6 py-4 text-right">
        <span className="font-mono text-sm text-primary glow-text-subtle">{fmt$(s.total_usd)}</span>
      </td>
      <td className="px-6 py-4 text-right">
        <TrendBadge pct={s.pct_change} />
      </td>
      <td className="px-6 py-4">
        <Sparkline data={s.sparkline} color={s.pct_change > 10 ? "#ef4444" : "#22c55e"} />
      </td>
      <td className="px-6 py-4 text-right">
        <Link
          href={detailHref}
          className="text-xs text-muted-foreground hover:text-primary transition-colors font-mono uppercase tracking-wider"
        >
          Detail →
        </Link>
      </td>
    </tr>
  );
}

function EmptyState({
  selectedRepo,
  error,
}: {
  selectedRepo: string | null;
  error: string | null;
}) {
  return (
    <div className="bg-card rounded-[var(--radius)] border border-border p-10 animate-fade-in-up stagger-5 relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
      <div className="max-w-xl">
        <div className="flex items-center gap-2 mb-3">
          <div className="h-9 w-9 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
            <DatabaseZap className="h-4 w-4 text-primary" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">
              {selectedRepo ? "Repo Analysis Not Ready" : "Connect Your First Repo"}
            </p>
            <p className="text-[11px] text-muted-foreground font-mono">
              {selectedRepo ? "Use repo sync to attach analysis to the selected project" : "Connect a GitHub repo to bootstrap this workspace"}
            </p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground leading-6 mb-5">
          {selectedRepo
            ? `The selected repo does not have dashboard analysis yet. Sync ${selectedRepo} from the Repos page to attach heuristic cost attribution and service views to its real GitHub history.`
            : "This workspace does not have any connected repos yet. Connect a GitHub repo to load real commit and PR history, then attach repo-scoped demo cost analysis to that project."}
        </p>
        <div className="flex items-center gap-3 mb-5 text-[11px] text-muted-foreground font-mono">
          <span className="inline-flex items-center gap-1.5"><Server className="h-3.5 w-3.5 text-primary" /> 4 services</span>
          <span className="inline-flex items-center gap-1.5"><GitBranch className="h-3.5 w-3.5 text-primary" /> real repo history</span>
          <span className="inline-flex items-center gap-1.5"><DollarSign className="h-3.5 w-3.5 text-primary" /> repo-scoped demo costs</span>
        </div>
        <Link
          href={selectedRepo ? `/repos?repo=${encodeURIComponent(selectedRepo)}` : "/repos"}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] transition-all"
        >
          <DatabaseZap className="h-4 w-4" />
          {selectedRepo ? "Open Repos" : "Connect Repo"}
        </Link>
        {error && (
          <div className="mt-4 bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono">
            ✗ {error}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CostOverviewPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading analysis...</div>}>
      <CostOverviewPageContent />
    </Suspense>
  );
}

function CostOverviewPageContent() {
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [summaries, setSummaries] = useState<ServiceCostSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [bootstrappingRepo, setBootstrappingRepo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latestFailed, setLatestFailed] = useState<PREstimate | null>(null);

  async function syncSelectedRepo(repo: string) {
    const repos = await api.repos.list();
    const selected = repos.find((entry: ConnectedRepo) => entry.github_full_name === repo);
    if (!selected) return;
    await api.repos.sync(selected.id);
  }

  async function load() {
    if (!accessToken) {
      setSummaries([]);
      setLoading(false);
      return;
    }
    if (!selectedRepo) {
      setSummaries([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const nextSummaries = await api.costs.overview(selectedRepo, "30d");
      if (nextSummaries.length === 0 && bootstrappingRepo !== selectedRepo) {
        setBootstrappingRepo(selectedRepo);
        await syncSelectedRepo(selectedRepo);
        const hydratedSummaries = await api.costs.overview(selectedRepo, "30d");
        hydratedSummaries.sort((a, b) => b.total_usd - a.total_usd);
        setSummaries(hydratedSummaries);
        return;
      }
      nextSummaries.sort((a, b) => b.total_usd - a.total_usd);
      setSummaries(nextSummaries);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBootstrappingRepo((current) => (current === selectedRepo ? null : current));
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) return;
    setBootstrappingRepo(null);
    void load();
  }, [authLoading, accessToken, selectedRepo]);

  useEffect(() => {
    if (authLoading || !accessToken || !selectedRepo) {
      setLatestFailed(null);
      return;
    }
    let cancelled = false;
    const fetchFailed = async () => {
      try {
        const rows = await api.estimates.list(selectedRepo);
        if (cancelled) return;
        const failed = rows.find((r) => r.gate_status === "fail") ?? null;
        setLatestFailed(failed);
      } catch {
        /* ignore — widget is non-critical */
      }
    };
    void fetchFailed();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void fetchFailed();
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [authLoading, accessToken, selectedRepo]);

  const total = summaries.reduce((sum, row) => sum + row.total_usd, 0);
  const alerts = summaries.filter((summary) => summary.pct_change > 10).length;

  return (
    <div className="p-8 max-w-[1400px]">
      <div className="mb-8 animate-fade-in-up stagger-1">
        <div className="flex items-center gap-2 mb-1">
          <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
          <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Dashboard</span>
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Cost Overview</h1>
        <p className="text-sm text-muted-foreground mt-1 font-mono">Last 30 days · All services</p>
      </div>

      {latestFailed && (
        <Link
          href={`/estimates?repo=${encodeURIComponent(selectedRepo ?? "")}`}
          className="group block mb-6 rounded-[var(--radius)] border border-destructive/30 bg-destructive/5 p-4 hover:bg-destructive/10 hover:shadow-[0_0_24px_rgba(239,68,68,0.2)] transition-all animate-fade-in-up relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-destructive/70 via-destructive/20 to-transparent" />
          <div className="flex items-center gap-4">
            <div className="h-10 w-10 bg-destructive/10 border border-destructive/30 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0">
              <XCircle className="h-5 w-5 text-red-400" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="h-1.5 w-1.5 bg-red-400 rounded-full animate-pulse" />
                <span className="text-[10px] text-red-400 uppercase tracking-[0.2em] font-mono font-medium">
                  Live · Cost Gate Failed
                </span>
              </div>
              <p className="text-sm font-semibold text-foreground truncate">
                {latestFailed.pr_title ?? `PR #${latestFailed.pr_number}`}
                {latestFailed.total_delta_usd != null && (
                  <span className="ml-2 text-red-400 font-mono">
                    +{fmt$(latestFailed.total_delta_usd, 0)}/mo
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono mt-0.5 truncate">
                {latestFailed.repo} · #{latestFailed.pr_number} · {fmtDate(latestFailed.estimated_at)}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 border border-primary/30 text-primary rounded-[var(--radius-sm)] text-[10px] font-mono uppercase tracking-wider font-medium group-hover:bg-primary/15 shrink-0">
              <Zap className="h-3 w-3" /> Optimize <ArrowRight className="h-3 w-3" />
            </span>
          </div>
        </Link>
      )}

      {!selectedRepo && !authLoading ? (
        <div className="text-muted-foreground text-sm font-mono">Select a repo to view dashboard analysis.</div>
      ) : authLoading || loading || bootstrappingRepo === selectedRepo ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading analysis...</div>
      ) : summaries.length === 0 ? (
        <EmptyState selectedRepo={selectedRepo} error={error} />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4 mb-8">
            <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-2 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/60 via-accent-secondary/20 to-transparent" />
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Total Spend</p>
                <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
                  <DollarSign className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-primary glow-text font-mono">{fmt$(total)}</p>
              <p className="text-[11px] text-muted-foreground mt-1 font-mono">30-day period</p>
            </div>

            <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-3 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/30 via-transparent to-transparent" />
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Services</p>
                <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
                  <Server className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-foreground">{summaries.length}</p>
              <p className="text-[11px] text-muted-foreground mt-1 font-mono">tracked</p>
            </div>

            <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-4 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-destructive/40 via-transparent to-transparent" />
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Cost Alerts</p>
                <div className="h-7 w-7 bg-destructive/10 border border-destructive/20 rounded-[var(--radius-sm)] flex items-center justify-center">
                  <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-red-400">{alerts}</p>
              <p className="text-[11px] text-muted-foreground mt-1 font-mono">&gt;10% increase</p>
            </div>
          </div>

          {error && (
            <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">
              ✗ Failed to load cost data: {error}
            </div>
          )}

          <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-5 relative">
            <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
            <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 bg-primary rounded-full" />
                <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Service Breakdown</span>
              </div>
              <span className="text-[10px] text-muted-foreground font-mono">{summaries.length} services</span>
            </div>

            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Service</th>
                  <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">30d Spend</th>
                  <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">vs Prior</th>
                  <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Trend</th>
                  <th className="px-6 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary, index) => (
                  <ServiceRow key={summary.service_id} s={summary} idx={index} selectedRepo={selectedRepo} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
