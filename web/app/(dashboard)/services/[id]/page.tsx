"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from "recharts";
import { api, type ServiceCostDetail, type CommitWithChange } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { fmt$, fmtDate, fmtShortDate } from "@/lib/utils";
import { ArrowLeft, TrendingUp, TrendingDown, DollarSign, Target, GitCommit } from "lucide-react";

const RESOURCE_COLORS: Record<string, string> = {
  EC2: "#22c55e",
  RDS: "#0ea5e9",
  Lambda: "#f59e0b",
  S3: "#10b981",
  SQS: "#f43f5e",
};

export default function ServiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading…</div>}>
      <ServiceDetailPageContent params={params} />
    </Suspense>
  );
}

function ServiceDetailPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [detail, setDetail] = useState<ServiceCostDetail | null>(null);
  const [commits, setCommits] = useState<CommitWithChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState("30d");

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken) {
      setDetail(null);
      setCommits([]);
      setLoading(false);
      return;
    }
    if (!selectedRepo) {
      setDetail(null);
      setCommits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    Promise.all([
      api.costs.detail(id, selectedRepo, range),
      api.commits.list({ repo: selectedRepo, service_id: id }),
    ])
      .then(([d, c]) => {
        setDetail(d);
        setCommits(c);
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [id, range, authLoading, accessToken, selectedRepo]);

  if (loading) return <div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading…</div>;
  if (error) return <div className="p-8 text-red-400 text-sm font-mono">✗ {error}</div>;
  if (!detail) return null;

  const timeSeries = detail.time_series.map(d => ({
    date: fmtShortDate(d.date),
    usd: d.amount_usd,
  }));

  const maxUsd = Math.max(...timeSeries.map(d => d.usd));

  return (
    <div className="p-8 max-w-[1400px]">
      <Link href={selectedRepo ? `/dashboard?repo=${encodeURIComponent(selectedRepo)}` : "/dashboard"} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary mb-6 transition-colors font-mono animate-fade-in">
        <ArrowLeft className="h-4 w-4" /> overview
      </Link>

      <div className="mb-8 animate-fade-in-up stagger-1">
        <div className="flex items-center gap-2 mb-1">
          <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
          <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Service</span>
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">{detail.service_name}</h1>
        <p className="text-sm text-muted-foreground mt-1 font-mono">{range} cost detail</p>
      </div>

      <div className="flex gap-1 mb-8 animate-fade-in-up stagger-2">
        {["7d", "30d", "90d"].map(r => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`px-4 py-2 rounded-[var(--radius-sm)] text-xs font-mono font-medium transition-all ${
              range === r
                ? "bg-primary text-primary-foreground shadow-[0_0_15px_rgba(34,197,94,0.25)]"
                : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-primary/30"
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-3 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/60 via-accent-secondary/20 to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Period Spend</p>
            <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <DollarSign className="h-3.5 w-3.5 text-primary" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-primary glow-text font-mono">
            {fmt$(detail.time_series.reduce((s, d) => s + d.amount_usd, 0))}
          </p>
        </div>

        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-4 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/30 via-transparent to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">30d Baseline</p>
            <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <Target className="h-3.5 w-3.5 text-primary" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-foreground">
            {detail.cost_baseline ? fmt$(detail.cost_baseline) : "—"}
          </p>
        </div>

        <div className="bg-card rounded-[var(--radius)] border border-border p-5 card-glow animate-fade-in-up stagger-5 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/30 via-transparent to-transparent" />
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Commits</p>
            <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
              <GitCommit className="h-3.5 w-3.5 text-primary" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-foreground">{commits.length}</p>
        </div>
      </div>

      {/* Time series chart */}
      <div className="bg-card rounded-[var(--radius)] border border-border p-6 mb-6 animate-fade-in-up stagger-6 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
        <div className="flex items-center gap-2 mb-5">
          <div className="h-3 w-[3px] bg-primary" />
          <h2 className="text-sm font-semibold text-foreground">Daily Cost</h2>
          <span className="ml-auto text-[10px] text-muted-foreground font-mono">{timeSeries.length} days</span>
        </div>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={timeSeries}>
            <defs>
              <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#22c55e" stopOpacity={0.2} />
                <stop offset="50%" stopColor="#22c55e" stopOpacity={0.05} />
                <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#2b2b2f" />
            <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#6e7681", fontFamily: "JetBrains Mono, monospace" }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis tickFormatter={(v: number) => `$${v.toFixed(0)}`} tick={{ fontSize: 10, fill: "#6e7681", fontFamily: "JetBrains Mono, monospace" }} tickLine={false} axisLine={false} />
            <Tooltip
              formatter={(v) => [fmt$(Number(v), 2), "Daily cost"]}
              contentStyle={{
                fontSize: 11,
                fontFamily: "JetBrains Mono, monospace",
                borderRadius: "var(--radius-sm)",
                border: "1px solid #2b2b2f",
                backgroundColor: "#131318",
                color: "#22c55e",
                boxShadow: "0 0 20px rgba(34, 197, 94, 0.1)",
              }}
            />
            <Area
              type="monotone"
              dataKey="usd"
              stroke="#22c55e"
              strokeWidth={2}
              fill="url(#grad)"
              dot={(props) => {
                const { cx, cy, payload } = props;
                if (payload.usd >= maxUsd * 0.9) {
                  return <circle key={cx} cx={cx} cy={cy} r={4} fill="#ef4444" strokeWidth={0} />;
                }
                return <circle key={cx} cx={cx} cy={cy} r={0} />;
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-6">
        {/* Resource breakdown */}
        <div className="bg-card rounded-[var(--radius)] border border-border p-6 animate-fade-in-up stagger-7 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/40 via-transparent to-transparent" />
          <div className="flex items-center gap-2 mb-5">
            <div className="h-3 w-[3px] bg-primary" />
            <h2 className="text-sm font-semibold text-foreground">Resource Breakdown</h2>
          </div>
          <ResponsiveContainer width="100%" height={170}>
            <BarChart data={detail.resource_breakdown} layout="vertical">
              <XAxis type="number" tickFormatter={(v: number) => `$${v.toFixed(0)}`} tick={{ fontSize: 10, fill: "#6e7681", fontFamily: "JetBrains Mono, monospace" }} tickLine={false} axisLine={false} />
              <YAxis dataKey="resource_type" type="category" tick={{ fontSize: 10, fill: "#6e7681", fontFamily: "JetBrains Mono, monospace" }} tickLine={false} axisLine={false} width={52} />
              <Tooltip
                formatter={(v) => [fmt$(Number(v), 2), ""]}
                contentStyle={{
                  fontSize: 11,
                  fontFamily: "JetBrains Mono, monospace",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid #2b2b2f",
                  backgroundColor: "#131318",
                  color: "#e4e8ed",
                  boxShadow: "0 0 15px rgba(0,0,0,0.3)",
                }}
              />
              <Bar dataKey="total_usd" radius={[0, 4, 4, 0]}>
                {detail.resource_breakdown.map(r => (
                  <Cell key={r.resource_type} fill={RESOURCE_COLORS[r.resource_type] ?? "#6e7681"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap gap-3 mt-4 pt-3 border-t border-border">
            {detail.resource_breakdown.map(r => (
              <div key={r.resource_type} className="flex items-center gap-1.5">
                <div className="h-2 w-2 rounded-sm" style={{ backgroundColor: RESOURCE_COLORS[r.resource_type] ?? "#6e7681" }} />
                <span className="text-[10px] font-mono text-muted-foreground">{r.resource_type}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Commit attribution */}
        <div className="bg-card rounded-[var(--radius)] border border-border p-6 animate-fade-in-up stagger-8 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary/40 via-transparent to-transparent" />
          <div className="flex items-center gap-2 mb-5">
            <div className="h-3 w-[3px] bg-primary" />
            <h2 className="text-sm font-semibold text-foreground">Attributed Commits</h2>
            <span className="ml-auto text-[10px] text-muted-foreground font-mono">{commits.length}</span>
          </div>
          {commits.length === 0 ? (
            <p className="text-sm text-muted-foreground font-mono">No commits attributed.</p>
          ) : (
            <div className="space-y-0 max-h-52 overflow-y-auto">
              {commits.map(c => (
                <div key={c.sha} className="py-3 border-b border-border last:border-0 text-xs group">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-foreground font-medium leading-snug line-clamp-1">{c.message}</p>
                      <p className="text-muted-foreground mt-1 font-mono text-[10px]">
                        <span className="text-primary/60">{c.sha.slice(0, 7)}</span>
                        <span className="mx-1 text-border">·</span>
                        {c.author}
                        <span className="mx-1 text-border">·</span>
                        {c.merged_at ? fmtDate(c.merged_at) : "—"}
                      </p>
                    </div>
                    {c.estimated_delta_usd != null && (
                      <span className={`shrink-0 flex items-center gap-0.5 font-mono font-semibold text-[11px] ${c.estimated_delta_usd > 0 ? "text-red-400" : "text-primary glow-text-subtle"}`}>
                        {c.estimated_delta_usd > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {fmt$(Math.abs(c.estimated_delta_usd))}/mo
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
