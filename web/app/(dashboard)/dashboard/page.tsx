"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, type ServiceCostSummary } from "@/lib/api";
import { fmt$, fmtPct } from "@/lib/utils";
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
  loadingDemo,
  onLoadDemo,
  error,
}: {
  loadingDemo: boolean;
  onLoadDemo: () => Promise<void>;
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
            <p className="text-sm font-semibold text-foreground">Load Acme Demo Analysis</p>
            <p className="text-[11px] text-muted-foreground font-mono">Provision a working sample workspace into this org</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground leading-6 mb-5">
          This org does not have any tracked services yet. Load the Acme demo dataset to populate the dashboard with
          90 days of cost analysis, attributed commits, PR impact history, and a connected GitHub repo.
        </p>
        <div className="flex items-center gap-3 mb-5 text-[11px] text-muted-foreground font-mono">
          <span className="inline-flex items-center gap-1.5"><Server className="h-3.5 w-3.5 text-primary" /> 4 services</span>
          <span className="inline-flex items-center gap-1.5"><GitBranch className="h-3.5 w-3.5 text-primary" /> acme/backend</span>
          <span className="inline-flex items-center gap-1.5"><DollarSign className="h-3.5 w-3.5 text-primary" /> 90-day spend history</span>
        </div>
        <button
          onClick={() => void onLoadDemo()}
          disabled={loadingDemo}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] disabled:opacity-50 transition-all"
        >
          <DatabaseZap className="h-4 w-4" />
          {loadingDemo ? "Loading Demo Data..." : "Load Demo Data"}
        </button>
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
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      nextSummaries.sort((a, b) => b.total_usd - a.total_usd);
      setSummaries(nextSummaries);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, accessToken, selectedRepo]);

  async function handleLoadDemo() {
    setLoadingDemo(true);
    setError(null);
    try {
      await api.demo.load();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingDemo(false);
    }
  }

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

      {!selectedRepo && !authLoading ? (
        <div className="text-muted-foreground text-sm font-mono">Select a repo to view dashboard analysis.</div>
      ) : authLoading || loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading analysis...</div>
      ) : summaries.length === 0 ? (
        <EmptyState loadingDemo={loadingDemo} onLoadDemo={handleLoadDemo} error={error} />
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
