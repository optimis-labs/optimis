"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { api, type CommitAttributionDetail, type Confidence } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { fmt$, fmtDate } from "@/lib/utils";
import { ArrowLeft, GitCommit, AlertTriangle, CheckCircle2, HelpCircle, Tags } from "lucide-react";

const CONFIDENCE_STYLES: Record<Confidence, { cls: string; blurb: string; icon: typeof CheckCircle2 }> = {
  HIGH: {
    cls: "bg-primary/10 text-primary border border-primary/30",
    blurb: "Attributed via AWS Split Cost Allocation Data or IaC provenance — highest confidence.",
    icon: CheckCircle2,
  },
  MEDIUM: {
    cls: "bg-warning/10 text-warning border border-warning/30",
    blurb: "Deploy window: single commit deployed in this hour, then cost moved.",
    icon: CheckCircle2,
  },
  LOW: {
    cls: "bg-orange-500/10 text-orange-400 border border-orange-500/30",
    blurb: "Multiple commits deployed in the same hour — all shown as plausible candidates.",
    icon: AlertTriangle,
  },
  "N/A": {
    cls: "bg-muted text-muted-foreground border border-border",
    blurb: "No deploy in window — not attributable to a commit.",
    icon: HelpCircle,
  },
};

const METHOD_EXPLAIN: Record<string, string> = {
  split_cost_allocation: "AWS Split Cost Allocation Data — per-task cost split by CPU/memory weighted share, filtered to tasks tagged with this commit's SHA.",
  iac_create: "Resource created by this commit's Terraform apply. Entire cost while the resource is new is attributed to the commit.",
  iac_modify: "Resource modified by this commit's Terraform apply. Delta attributed to the commit.",
  deploy_window_single: "Only one commit deployed in the 3-hour window before the cost moved, so the delta is attributed here.",
  deploy_window_multiple: "Multiple commits deployed in the same 3-hour window. Delta split evenly across candidates — low confidence.",
  organic: "No deploy in window. Attributed to the organic baseline-growth bucket.",
};

export default function CommitDetailPage({ params }: { params: Promise<{ sha: string }> }) {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading…</div>}>
      <CommitDetailPageContent params={params} />
    </Suspense>
  );
}

function CommitDetailPageContent({ params }: { params: Promise<{ sha: string }> }) {
  const { sha } = use(params);
  const { loading: authLoading, accessToken } = useAuth();
  const [detail, setDetail] = useState<CommitAttributionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    api.attributions.detail(sha)
      .then(setDetail)
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  }, [sha, authLoading, accessToken]);

  if (authLoading || loading) {
    return <div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading commit…</div>;
  }
  if (!accessToken) {
    return <div className="p-8 text-muted-foreground text-sm font-mono">Sign in to see commit attributions.</div>;
  }
  if (error || !detail) {
    return (
      <div className="p-8">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary font-mono uppercase tracking-wider mb-4">
          <ArrowLeft className="h-3 w-3" /> Back to dashboard
        </Link>
        <div className="text-red-400 text-sm font-mono">{error ?? "No detail found."}</div>
      </div>
    );
  }

  const conf = CONFIDENCE_STYLES[detail.confidence];
  const ConfIcon = conf.icon;

  // Build unified timeline per hour, summed across resources
  const byHour = new Map<string, number>();
  for (const t of detail.timeline) {
    byHour.set(t.hour, (byHour.get(t.hour) ?? 0) + t.cost_usd);
  }
  const chartData = Array.from(byHour.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, cost]) => ({ hour, cost_usd: cost, label: new Date(hour).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" }) }));

  return (
    <div className="p-6 md:p-10 space-y-6 max-w-6xl">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary font-mono uppercase tracking-wider">
        <ArrowLeft className="h-3 w-3" /> Back to dashboard
      </Link>

      {/* Header */}
      <div className="bg-card rounded-[var(--radius)] border border-border p-6">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0">
            <GitCommit className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground">{detail.message ?? "(no message)"}</h1>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-mono uppercase tracking-wider ${conf.cls}`}>
                <ConfIcon className="h-3 w-3" />
                {detail.confidence}
              </span>
            </div>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              <span className="text-foreground">{detail.commit_sha.slice(0, 7)}</span>
              {" · "}
              {detail.author ?? "unknown"}
              {detail.pr_number && ` · PR #${detail.pr_number}`}
              {detail.repo && ` · ${detail.repo}`}
              {detail.deployed_at && ` · deployed ${fmtDate(detail.deployed_at)}`}
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Attributed Δ</div>
            <div className="font-mono text-2xl text-foreground glow-text-subtle mt-1">{fmt$(detail.total_delta_usd)}</div>
            <div className="text-[11px] text-muted-foreground font-mono mt-1">Bucket {detail.bucket}</div>
          </div>
        </div>

        {/* Method explanation */}
        <div className="mt-4 pt-4 border-t border-border space-y-2">
          <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Method</div>
          {detail.methods.map(m => (
            <div key={m} className="text-sm text-foreground">
              <span className="font-mono text-primary">{m}</span>
              <span className="text-muted-foreground"> — {METHOD_EXPLAIN[m] ?? "Attribution method."}</span>
            </div>
          ))}
        </div>

        {/* Plausible candidates (ambiguous) */}
        {detail.plausible_candidates.length > 1 && (
          <div className="mt-4 pt-4 border-t border-border">
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground uppercase tracking-widest font-mono mb-2">
              <Tags className="h-3 w-3" /> Co-deployed in same hour
            </div>
            <div className="flex flex-wrap gap-2">
              {detail.plausible_candidates.map(c => (
                <Link
                  key={c}
                  href={`/commits/${c}`}
                  className={`px-2 py-1 rounded-[var(--radius-sm)] text-xs font-mono border ${
                    c === detail.commit_sha ? "border-primary/40 text-primary bg-primary/5" : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {c.slice(0, 7)}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Timeline */}
      {chartData.length > 0 && (
        <div className="bg-card rounded-[var(--radius)] border border-border p-6">
          <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono mb-4">
            Resource cost timeline · before → after deploy
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="label" stroke="#9ca3af" fontSize={11} />
                <YAxis stroke="#9ca3af" fontSize={11} tickFormatter={v => `$${v}`} />
                <Tooltip
                  contentStyle={{ background: "#0a0a0a", border: "1px solid #374151", fontSize: 12 }}
                  formatter={(v) => [fmt$(typeof v === "number" ? v : Number(v ?? 0)), "cost"]}
                />
                {detail.deployed_at && (
                  <ReferenceLine
                    x={new Date(detail.deployed_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" })}
                    stroke="#22c55e"
                    strokeDasharray="4 4"
                    label={{ value: "deploy", position: "insideTop", fontSize: 10, fill: "#22c55e" }}
                  />
                )}
                <Area type="monotone" dataKey="cost_usd" stroke="#22c55e" fill="#22c55e" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Resources affected */}
      <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
        <div className="px-6 py-3 border-b border-border text-[10px] text-muted-foreground uppercase tracking-widest font-mono">
          Resources affected
        </div>
        <table className="w-full">
          <thead className="bg-muted/30 border-b border-border">
            <tr>
              <th className="px-6 py-2 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Resource</th>
              <th className="px-6 py-2 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Hour</th>
              <th className="px-6 py-2 text-right text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Δ</th>
            </tr>
          </thead>
          <tbody>
            {detail.attributions.map(a => (
              <tr key={a.id} className="border-b border-border">
                <td className="px-6 py-3 font-mono text-[11px] text-muted-foreground truncate max-w-lg">{a.resource_id}</td>
                <td className="px-6 py-3 text-xs text-muted-foreground font-mono">{new Date(a.hour).toLocaleString()}</td>
                <td className="px-6 py-3 text-right font-mono text-sm text-foreground">{fmt$(a.cost_delta_usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
