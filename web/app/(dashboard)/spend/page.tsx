"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { api, type AttributionRow, type SpendSummaryData, type Confidence, type Bucket } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { fmt$, fmtPct } from "@/lib/utils";
import { TrendingUp, TrendingDown, Minus, AlertTriangle, CheckCircle2, HelpCircle, Layers, ArrowRight } from "lucide-react";

const CONFIDENCE_STYLES: Record<Confidence, { cls: string; tip: string; icon: typeof CheckCircle2 }> = {
  HIGH: {
    cls: "bg-primary/10 text-primary border border-primary/30",
    tip: "Attributed via AWS Split Cost Allocation Data or IaC change at apply time.",
    icon: CheckCircle2,
  },
  MEDIUM: {
    cls: "bg-warning/10 text-warning border border-warning/30",
    tip: "Deploy window: single commit deployed in this hour, before the cost moved.",
    icon: CheckCircle2,
  },
  LOW: {
    cls: "bg-orange-500/10 text-orange-400 border border-orange-500/30",
    tip: "Multiple commits deployed in the same hour — all plausible candidates.",
    icon: AlertTriangle,
  },
  "N/A": {
    cls: "bg-muted text-muted-foreground border border-border",
    tip: "No deploy in window — organic traffic or console-side change.",
    icon: HelpCircle,
  },
};

const BUCKET_LABEL: Record<Bucket, { label: string; blurb: string }> = {
  A: { label: "Bucket A — IaC", blurb: "Infra created or modified" },
  B: { label: "Bucket B — Code", blurb: "Usage drift on existing resource" },
  C: { label: "Bucket C — Organic", blurb: "Traffic/pricing, not a commit" },
  ambiguous: { label: "Ambiguous", blurb: "Multiple commits same hour" },
};

const METHOD_LABEL: Record<string, string> = {
  split_cost_allocation: "split-cost allocation",
  iac_create: "IaC create",
  iac_modify: "IaC modify",
  deploy_window_single: "deploy window",
  deploy_window_multiple: "co-deploy window",
  organic: "organic",
};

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

function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const style = CONFIDENCE_STYLES[confidence];
  const Icon = style.icon;
  return (
    <span title={style.tip} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-mono uppercase tracking-wider ${style.cls}`}>
      <Icon className="h-3 w-3" />
      {confidence}
    </span>
  );
}

function OrganicRow({ organic }: { organic: number }) {
  return (
    <tr className="border-b border-border bg-muted/30">
      <td className="px-6 py-4" colSpan={2}>
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-foreground">Baseline growth</span>
          <span className="text-[11px] text-muted-foreground font-mono">— organic traffic + pricing</span>
        </div>
      </td>
      <td className="px-6 py-4 text-right">
        <span className="font-mono text-sm text-muted-foreground">{fmt$(organic)}</span>
      </td>
      <td className="px-6 py-4">
        <ConfidenceBadge confidence="N/A" />
      </td>
      <td className="px-6 py-4 text-[11px] text-muted-foreground font-mono">Bucket C</td>
      <td className="px-6 py-4"></td>
    </tr>
  );
}

function AttributionRowComp({ row, showCandidates }: { row: AttributionRow; showCandidates?: boolean }) {
  const bucket = BUCKET_LABEL[row.bucket];
  const methodLabel = METHOD_LABEL[row.method] ?? row.method;

  return (
    <tr className="row-hover border-b border-border">
      <td className="px-6 py-4">
        {row.commit_sha ? (
          <Link
            href={`/commits/${row.commit_sha}`}
            className="font-mono text-xs text-foreground hover:text-primary transition-colors"
          >
            {row.commit_sha.slice(0, 7)}
          </Link>
        ) : (
          <span className="text-muted-foreground font-mono text-xs">—</span>
        )}
        {showCandidates && row.plausible_candidates.length > 1 && (
          <div className="mt-1 text-[10px] text-muted-foreground font-mono">
            + {row.plausible_candidates.length - 1} co-deployed
          </div>
        )}
      </td>
      <td className="px-6 py-4">
        <div className="font-medium text-foreground text-sm truncate max-w-md">
          {row.message ?? "(no message)"}
        </div>
        <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
          {row.author ?? "unknown"}{row.pr_number ? ` · PR #${row.pr_number}` : ""}
        </div>
      </td>
      <td className="px-6 py-4 text-right">
        <span className="font-mono text-sm text-foreground">{fmt$(row.cost_delta_usd)}</span>
      </td>
      <td className="px-6 py-4">
        <ConfidenceBadge confidence={row.confidence} />
      </td>
      <td className="px-6 py-4">
        <div className="text-[11px] text-muted-foreground font-mono uppercase tracking-wider">
          {bucket.label}
        </div>
        <div className="text-[10px] text-muted-foreground/70 font-mono mt-0.5">via {methodLabel}</div>
      </td>
      <td className="px-6 py-4 text-right">
        {row.commit_sha && (
          <Link
            href={`/commits/${row.commit_sha}`}
            className="text-xs text-muted-foreground hover:text-primary transition-colors font-mono uppercase tracking-wider"
          >
            Detail <ArrowRight className="inline h-3 w-3" />
          </Link>
        )}
      </td>
    </tr>
  );
}

export default function SpendPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading spend…</div>}>
      <SpendPageContent />
    </Suspense>
  );
}

function SpendPageContent() {
  const { loading: authLoading, accessToken } = useAuth();
  const [range, setRange] = useState<"7d" | "14d" | "30d">("7d");
  const [minConfidence, setMinConfidence] = useState<Confidence | null>(null);
  const [summary, setSummary] = useState<SpendSummaryData | null>(null);
  const [rows, setRows] = useState<AttributionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const daysBack = range === "7d" ? 7 : range === "14d" ? 14 : 30;
    const from = new Date(Date.now() - daysBack * 86400_000).toISOString();

    Promise.all([
      api.attributions.spendSummary(range),
      api.attributions.list({ from, min_confidence: minConfidence ?? undefined, limit: 200 }),
    ])
      .then(([s, r]) => {
        setSummary(s);
        // Filter out organic rows for the ranked table — organic gets a dedicated row
        setRows(r.filter(x => x.bucket !== "C"));
      })
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  }, [authLoading, accessToken, range, minConfidence]);

  if (authLoading || loading) {
    return <div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading spend…</div>;
  }
  if (!accessToken) {
    return <div className="p-8 text-muted-foreground text-sm font-mono">Sign in to see cost attributions.</div>;
  }
  if (error || !summary) {
    return <div className="p-8 text-red-400 text-sm font-mono">Failed to load: {error ?? "no summary"}</div>;
  }

  return (
    <div className="p-6 md:p-10 space-y-6">
      {/* Hero */}
      <div>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-widest font-mono mb-2">
              Attributed cost · {range} window
            </p>
            <div className="flex items-baseline gap-4">
              <h1 className="text-5xl font-bold text-foreground font-mono glow-text-subtle">
                {fmt$(summary.total_usd)}
              </h1>
              <TrendBadge pct={summary.pct_change} />
            </div>
            <p className="text-sm text-muted-foreground mt-2 font-mono">
              {summary.delta_usd >= 0 ? "▲" : "▼"} {fmt$(Math.abs(summary.delta_usd))} vs. prior {range}
              {" · "}
              <span className="text-muted-foreground/80">
                organic {fmt$(summary.organic_usd)} ({fmtPct(summary.total_usd ? (summary.organic_usd / summary.total_usd) * 100 : 0)})
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(["7d", "14d", "30d"] as const).map(r => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-mono uppercase tracking-wider border transition-colors ${
                  range === r ? "bg-primary/10 text-primary border-primary/30" : "text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* Bucket breakdown */}
        <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
          {(["A", "B", "ambiguous", "C"] as const).map(b => (
            <div key={b} className="bg-card border border-border rounded-[var(--radius-sm)] p-4">
              <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono mb-1">
                {BUCKET_LABEL[b].label}
              </div>
              <div className="font-mono text-lg text-foreground">{fmt$(summary.bucket_breakdown[b] ?? 0)}</div>
              <div className="text-[11px] text-muted-foreground mt-1">{BUCKET_LABEL[b].blurb}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Confidence filter */}
      <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider">
        <span className="text-muted-foreground">Min confidence:</span>
        {(["LOW", "MEDIUM", "HIGH"] as Confidence[]).map(c => (
          <button
            key={c}
            onClick={() => setMinConfidence(minConfidence === c ? null : c)}
            className={`px-2 py-0.5 rounded-[var(--radius-sm)] border ${
              minConfidence === c ? CONFIDENCE_STYLES[c].cls : "text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            {c}
          </button>
        ))}
        {minConfidence && (
          <button
            onClick={() => setMinConfidence(null)}
            className="text-muted-foreground hover:text-foreground underline"
          >
            clear
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
        <table className="w-full">
          <thead className="bg-muted/30 border-b border-border">
            <tr>
              <th className="px-6 py-3 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Commit</th>
              <th className="px-6 py-3 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Message / Author</th>
              <th className="px-6 py-3 text-right text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Δ Cost</th>
              <th className="px-6 py-3 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Confidence</th>
              <th className="px-6 py-3 text-left text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Bucket · Method</th>
              <th className="px-6 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-muted-foreground text-sm font-mono">
                  No attributions in this window.
                </td>
              </tr>
            )}
            {rows.map(r => (
              <AttributionRowComp key={r.id} row={r} showCandidates={r.bucket === "ambiguous"} />
            ))}
            <OrganicRow organic={summary.organic_usd} />
          </tbody>
        </table>
      </div>

    </div>
  );
}
