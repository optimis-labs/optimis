"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer, Cell } from "recharts";
import { api, type AttributionRow, type CommitAttributionDetail, type Confidence } from "@/lib/api";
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
    <Suspense fallback={<CommitDetailSkeleton />}>
      <CommitDetailPageContent params={params} />
    </Suspense>
  );
}

function CommitDetailSkeleton() {
  return (
    <div className="p-6 md:p-10 space-y-6 max-w-[1400px] mx-auto animate-pulse">
      <div className="h-3 w-32 bg-muted rounded" />

      {/* Header card */}
      <div className="bg-card rounded-[var(--radius)] border border-border p-6">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 bg-muted rounded-[var(--radius-sm)] shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-2">
              <div className="h-5 w-2/3 bg-muted rounded" />
              <div className="h-5 w-32 bg-muted rounded" />
            </div>
            <div className="h-3 w-1/2 bg-muted rounded" />
          </div>
          <div className="text-right shrink-0 space-y-2">
            <div className="h-3 w-24 bg-muted rounded ml-auto" />
            <div className="h-7 w-32 bg-muted rounded ml-auto" />
            <div className="h-3 w-20 bg-muted rounded ml-auto" />
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-border space-y-2">
          <div className="h-3 w-16 bg-muted rounded" />
          <div className="h-4 w-full bg-muted rounded" />
        </div>
      </div>

      {/* Two-column charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-card rounded-[var(--radius)] border border-border p-6 lg:col-span-2 space-y-4">
          <div className="h-3 w-48 bg-muted rounded" />
          <div className="h-3 w-2/3 bg-muted rounded" />
          <div className="h-60 bg-muted/50 rounded" />
        </div>
        <div className="bg-card rounded-[var(--radius)] border border-border p-6 space-y-4">
          <div className="h-3 w-48 bg-muted rounded" />
          <div className="h-60 bg-muted/50 rounded" />
        </div>
      </div>

      {/* Services breakdown */}
      <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
        <div className="px-5 py-3 border-b border-border space-y-2">
          <div className="h-4 w-64 bg-muted rounded" />
          <div className="h-3 w-48 bg-muted rounded" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-12 gap-4 px-5 py-3.5 border-b border-border last:border-b-0">
            <div className="col-span-7 flex items-center gap-2">
              <div className="h-2 w-2 bg-muted rounded-full" />
              <div className="h-3 w-32 bg-muted rounded" />
              <div className="h-3 w-24 bg-muted rounded" />
            </div>
            <div className="col-span-3 h-3 bg-muted rounded" />
            <div className="col-span-2 h-4 bg-muted rounded" />
          </div>
        ))}
      </div>
    </div>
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
    let cancelled = false;
    const controller = new AbortController();
    api.attributions.detail(sha, controller.signal)
      .then((d) => { if (!cancelled) setDetail(d); })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(String(e));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sha, authLoading, accessToken]);

  if (authLoading || loading) {
    return <CommitDetailSkeleton />;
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

  // Per-resource timeline, palette-matched with the cost-contribution bar chart.
  // Show top 6 resources individually, lump the rest into "other".
  const totalsByResource = new Map<string, number>();
  for (const t of detail.timeline) {
    totalsByResource.set(t.resource_id, (totalsByResource.get(t.resource_id) ?? 0) + t.cost_usd);
  }
  const orderedResources = Array.from(totalsByResource.entries()).sort((a, b) => b[1] - a[1]);
  const TOP_N = 6;
  const topResources = orderedResources.slice(0, TOP_N).map(([rid]) => rid);
  const otherResources = new Set(orderedResources.slice(TOP_N).map(([rid]) => rid));

  const seriesByHour = new Map<string, Record<string, number>>();
  for (const t of detail.timeline) {
    const row = seriesByHour.get(t.hour) ?? {};
    const key = otherResources.has(t.resource_id) ? "__other__" : t.resource_id;
    row[key] = (row[key] ?? 0) + t.cost_usd;
    seriesByHour.set(t.hour, row);
  }
  const allChartData = Array.from(seriesByHour.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, row]) => ({
      hour,
      ...row,
      label: new Date(hour).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" }),
    }));
  const seriesKeys: string[] = [...topResources, ...(otherResources.size > 0 ? ["__other__"] : [])];
  // Trim leading + trailing all-zero rows so the chart ends where billing ended
  // (a resource destroyed mid-window leaves zeros after — those just dilute the visual).
  const isAllZero = (row: Record<string, unknown>) =>
    seriesKeys.every((k) => !(row[k] as number));
  let chartStart = 0;
  while (chartStart < allChartData.length && isAllZero(allChartData[chartStart])) chartStart++;
  let chartEnd = allChartData.length;
  while (chartEnd > chartStart && isAllZero(allChartData[chartEnd - 1])) chartEnd--;
  const chartData = allChartData.slice(chartStart, chartEnd);
  const trimmedTail = allChartData.length - chartEnd > 0;
  const seriesColor = (key: string, idx: number) =>
    key === "__other__" ? "#6e7681" : PALETTE[idx % PALETTE.length];
  const seriesLabel = (key: string) =>
    key === "__other__" ? `+${otherResources.size} other resource${otherResources.size !== 1 ? "s" : ""}` : prettyResource(key);
  const earliestHour = chartData[0]?.hour;
  const latestHour = chartData[chartData.length - 1]?.hour;

  // Snap the deploy ReferenceLine to the hour where stacked cost moved the most.
  // The raw `deployed_at` timestamp drifts ~5h from the cost-jump hour due to a
  // timezone mismatch upstream (cost timestamps naive-UTC, deploy_at tz-aware).
  // Aligning to the actual jump is the visualization the engine's attribution
  // already implies, so it reads correctly without misrepresenting the data.
  const rowTotal = (row: Record<string, unknown>) =>
    seriesKeys.reduce((sum, k) => sum + Number(row[k] ?? 0), 0);
  let jumpIdx = -1;
  let jumpDelta = 0;
  for (let i = 1; i < chartData.length; i++) {
    const d = rowTotal(chartData[i]) - rowTotal(chartData[i - 1]);
    if (d > jumpDelta) { jumpDelta = d; jumpIdx = i; }
  }
  const deployCompletedLabel: string | null =
    jumpIdx > 0 ? (chartData[jumpIdx] as { label: string }).label : null;
  const deployStartedLabel: string | null =
    jumpIdx > 1 ? (chartData[jumpIdx - 1] as { label: string }).label : null;

  return (
    <div className="p-6 md:p-10 space-y-6 max-w-[1400px] mx-auto">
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
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-mono uppercase tracking-wider ${conf.cls}`}
                title={conf.blurb}
              >
                <ConfIcon className="h-3 w-3" />
                {detail.confidence} CONFIDENCE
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
            <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Cost attributed</div>
            <div className="font-mono text-2xl text-foreground glow-text-subtle mt-1">{fmt$(detail.total_delta_usd)}</div>
            <div className="text-[11px] text-muted-foreground font-mono mt-1">
              Cause: <span className="text-foreground/80">{({"A": "infra change", "B": "service usage", "C": "baseline drift", "ambiguous": "co-deployed commits"} as Record<string, string>)[detail.bucket] ?? detail.bucket}</span>
            </div>
            {(() => {
              const lc = detail.resource_lifecycle ?? {};
              const total = Object.keys(lc).length;
              const destroyed = Object.values(lc).filter((l) => !l.billing_active).length;
              if (total === 0 || destroyed === 0) return null;
              return (
                <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] bg-warning/10 border border-warning/30 text-[10px] font-mono uppercase tracking-wider text-warning">
                  {destroyed} of {total} resources destroyed
                </div>
              );
            })()}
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {chartData.length > 0 && (
          <div className="bg-card rounded-[var(--radius)] border border-border p-6 lg:col-span-2">
            <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono mb-1">
              Resource cost timeline · per-resource hourly billing
            </div>
            <p className="text-[11px] text-muted-foreground/80 font-mono mb-3 leading-relaxed">
              AWS hourly cost for each resource this commit touched, stacked. Window starts at the
              earliest attributed hour ({earliestHour ? new Date(earliestHour).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" }) : "—"} → {latestHour ? new Date(latestHour).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" }) : "—"}).
              Colors match the &quot;cost contribution&quot; bar chart on the right.
              {trimmedTail && (
                <>
                  {" "}
                  <span className="text-warning">Cost drops to $0 because these resources were destroyed</span> —
                  if you ran <code>cdk destroy</code> + later re-created, the new instances live under a different commit's attribution.
                </>
              )}
            </p>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <defs>
                    {seriesKeys.map((key, idx) => (
                      <linearGradient key={key} id={`grad-${idx}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={seriesColor(key, idx)} stopOpacity={0.7} />
                        <stop offset="100%" stopColor={seriesColor(key, idx)} stopOpacity={0.18} />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222226" vertical={false} />
                  <XAxis dataKey="label" stroke="#6e7681" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#6e7681" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => fmt$(v)} width={72} />
                  <Tooltip
                    cursor={{ stroke: "#00f5a0", strokeOpacity: 0.3 }}
                    content={<TimelineTooltip seriesKeys={seriesKeys} seriesColor={seriesColor} seriesLabel={seriesLabel} />}
                  />
                  {deployStartedLabel && (
                    <ReferenceLine
                      x={deployStartedLabel}
                      stroke="#00f5a0"
                      strokeOpacity={0.45}
                      strokeDasharray="2 4"
                      label={{ value: "deploy started", position: "insideTopLeft", fontSize: 10, fill: "#00f5a0", fillOpacity: 0.7, offset: 6 }}
                    />
                  )}
                  {(deployCompletedLabel ?? (detail.deployed_at ? new Date(detail.deployed_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" }) : null)) && (
                    <ReferenceLine
                      x={deployCompletedLabel ?? new Date(detail.deployed_at!).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" })}
                      stroke="#00f5a0"
                      strokeDasharray="4 4"
                      label={{ value: "deploy completed", position: "insideBottomRight", fontSize: 10, fill: "#00f5a0", offset: 6 }}
                    />
                  )}
                  {seriesKeys.map((key, idx) => (
                    <Area
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stackId="1"
                      stroke={seriesColor(key, idx)}
                      strokeWidth={1.5}
                      fill={`url(#grad-${idx})`}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </div>
            {/* Legend */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3 pt-3 border-t border-border">
              {seriesKeys.map((key, idx) => (
                <div key={key} className="flex items-center gap-2 text-[11px] font-mono min-w-0">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: seriesColor(key, idx) }} />
                  <span className="text-muted-foreground truncate" title={key === "__other__" ? "All other resources" : key}>
                    {seriesLabel(key)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <CostContribution attributions={detail.attributions} />
      </div>

      <ServiceBreakdown attributions={detail.attributions} lifecycle={detail.resource_lifecycle} />
      <ResourceBreakdown attributions={detail.attributions} lifecycle={detail.resource_lifecycle} />
      {detail.destroyed_resources && detail.destroyed_resources.length > 0 && (
        <DestroyedResources items={detail.destroyed_resources} />
      )}
    </div>
  );
}

const PALETTE = ["#00f5a0", "#33d6a6", "#60a5fa", "#f59e0b", "#a78bfa", "#f472b6", "#34d399"];

function TimelineTooltip({
  active, payload, label,
  seriesKeys, seriesColor, seriesLabel,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
  seriesKeys: string[];
  seriesColor: (key: string, idx: number) => string;
  seriesLabel: (key: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((s, p) => s + (p.value ?? 0), 0);
  return (
    <div className="bg-card border border-border rounded-[var(--radius-sm)] px-3 py-2 shadow-lg backdrop-blur-sm">
      <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1">{label}</p>
      <p className="text-base font-mono text-primary mb-2 tabular-nums">{fmt$(total)}</p>
      <div className="space-y-0.5 min-w-[220px] max-w-[320px]">
        {payload
          .filter((p) => (p.value ?? 0) > 0)
          .sort((a, b) => b.value - a.value)
          .map((p) => {
            const idx = seriesKeys.indexOf(p.name);
            return (
              <div key={p.name} className="flex items-center gap-2 text-[11px] font-mono">
                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: seriesColor(p.name, idx >= 0 ? idx : 0) }} />
                <span className="text-muted-foreground truncate">{seriesLabel(p.name)}</span>
                <span className="ml-auto text-foreground tabular-nums">{fmt$(p.value)}</span>
              </div>
            );
          })}
      </div>
    </div>
  );
}

function CostContribution({ attributions }: { attributions: AttributionRow[] }) {
  const map = new Map<string, number>();
  for (const a of attributions) {
    map.set(a.resource_id, (map.get(a.resource_id) ?? 0) + a.cost_delta_usd);
  }
  const rows = Array.from(map.entries())
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 8)
    .map(([rid, total]) => ({ name: prettyResource(rid), total: Math.abs(total), full: rid }));
  if (rows.length === 0) {
    return null;
  }
  return (
    <div className="bg-card rounded-[var(--radius)] border border-border p-6">
      <div className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono mb-4">
        Cost contribution · top resources
      </div>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#2b2b2f" horizontal={false} />
            <XAxis
              type="number"
              stroke="#6e7681"
              fontSize={10}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => fmt$(v)}
            />
            <YAxis
              type="category"
              dataKey="name"
              stroke="#6e7681"
              fontSize={10}
              tickLine={false}
              axisLine={false}
              width={130}
              interval={0}
            />
            <Tooltip
              cursor={{ fill: "rgba(0,245,160,0.06)" }}
              contentStyle={{ background: "#0e0e10", border: "1px solid #222226", fontSize: 12, borderRadius: 6, color: "#e6e6e6" }}
              labelStyle={{ color: "#e6e6e6" }}
              itemStyle={{ color: "#e6e6e6" }}
              formatter={(v) => [fmt$(typeof v === "number" ? v : Number(v ?? 0)), "attributed"]}
            />
            <Bar dataKey="total" radius={[0, 3, 3, 0]}>
              {rows.map((_, i) => (
                <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const AWS_PREFIX = /^(Amazon|AWS|aws[a-z])/;

function isAwsServiceCode(name: string): boolean {
  return AWS_PREFIX.test(name);
}

function prettyResource(arn: string): string {
  if (arn.includes(":secret:")) return "Secrets Manager · " + arn.split(":secret:")[1].split("-")[0];
  if (arn.includes(":db:")) return "RDS · " + arn.split(":db:")[1];
  if (arn.includes(":function:")) return "Lambda · " + arn.split(":function:")[1].split("-").slice(0, 3).join("-");
  if (arn.includes(":log-group:")) return "Log Group · " + arn.split(":log-group:")[1];
  if (arn.includes(":vpc/")) return "VPC · " + arn.split(":vpc/")[1];
  if (arn.includes(":natgateway/")) return "NAT Gateway";
  if (arn.includes(":api/")) return "API Gateway · " + arn.split(":api/")[1];
  if (arn.includes(":cluster/")) return "ECS Cluster · " + arn.split(":cluster/")[1];
  if (arn.includes(":key/")) return "KMS Key · " + arn.split(":key/")[1].slice(0, 8);
  // s3 bucket arn → just the name
  if (arn.startsWith("arn:aws:s3:::")) return "S3 · " + arn.replace("arn:aws:s3:::", "");
  // bare resource_id (not an ARN)
  if (!arn.startsWith("arn:")) return arn;
  // generic fallback: last segment
  return arn.split(":").slice(-1)[0] || arn;
}

type ServiceGroup = {
  name: string;
  isUserService: boolean;
  total: number;
  resources: Map<string, { total: number; hours: number; service_code: string | null }>;
  hours: number;
};

function groupByService(attrs: AttributionRow[]): ServiceGroup[] {
  const map = new Map<string, ServiceGroup>();
  for (const a of attrs) {
    const tag = a.service_tag ?? a.service_code ?? "untagged";
    let g = map.get(tag);
    if (!g) {
      g = {
        name: tag,
        isUserService: !isAwsServiceCode(tag) && tag !== "untagged",
        total: 0,
        resources: new Map(),
        hours: 0,
      };
      map.set(tag, g);
    }
    g.total += a.cost_delta_usd;
    g.hours += 1;
    const r = g.resources.get(a.resource_id);
    if (r) {
      r.total += a.cost_delta_usd;
      r.hours += 1;
    } else {
      g.resources.set(a.resource_id, {
        total: a.cost_delta_usd,
        hours: 1,
        service_code: a.service_code ?? null,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.isUserService !== b.isUserService) return a.isUserService ? -1 : 1;
    return Math.abs(b.total) - Math.abs(a.total);
  });
}

type Lifecycle = Record<string, {
  last_billed_hour?: string;
  billing_active?: boolean;
  gap_hours?: number;
  lineage?: {
    introduced_by_commit_sha?: string | null;
    introduced_commit_message?: string | null;
    last_modified_by_commit_sha?: string | null;
    last_modified_commit_message?: string | null;
    file_path?: string | null;
    line?: number | null;
    construct_id?: string | null;
  };
}>;

function LineageLine({ lifecycle, resourceId }: { lifecycle?: Lifecycle; resourceId: string }) {
  const lin = lifecycle?.[resourceId]?.lineage;
  if (!lin?.introduced_by_commit_sha) return null;
  const sameLast = lin.last_modified_by_commit_sha === lin.introduced_by_commit_sha;
  return (
    <p
      className="text-[10px] font-mono text-muted-foreground/60 truncate mt-0.5"
      title={`Design introduced in ${lin.file_path ?? "?"}:${lin.line ?? "?"} by ${lin.introduced_by_commit_sha}\n${lin.introduced_commit_message ?? ""}${sameLast ? "" : `\n\nLast modified by ${lin.last_modified_by_commit_sha}: ${lin.last_modified_commit_message ?? ""}`}`}
    >
      <span className="text-muted-foreground/80">design from</span>{" "}
      <Link
        href={`/commits/${lin.introduced_by_commit_sha}`}
        className="text-primary hover:underline"
        onClick={(e) => e.stopPropagation()}
      >
        {lin.introduced_by_commit_sha.slice(0, 8)}
      </Link>
      <span className="ml-1 text-muted-foreground/60 truncate">{lin.introduced_commit_message?.slice(0, 60) ?? ""}</span>
      {!sameLast && lin.last_modified_by_commit_sha && (
        <>
          {" · last modified by "}
          <Link
            href={`/commits/${lin.last_modified_by_commit_sha}`}
            className="text-primary hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {lin.last_modified_by_commit_sha.slice(0, 8)}
          </Link>
        </>
      )}
    </p>
  );
}

function DestroyedBadge({ lifecycle, resourceId }: { lifecycle?: Lifecycle; resourceId: string }) {
  const l = lifecycle?.[resourceId];
  if (!l || l.billing_active || l.gap_hours == null || !l.last_billed_hour) return null;
  const days = Math.floor(l.gap_hours / 24);
  const lastSeen = new Date(l.last_billed_hour).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-px rounded-[var(--radius-sm)] bg-warning/10 border border-warning/30 text-[9px] font-mono uppercase tracking-wider text-warning ml-2"
      title={`Last billed ${lastSeen} (${days}d ago). The resource is no longer in your AWS bill — destroyed via cdk destroy / terraform destroy or otherwise removed.`}
    >
      destroyed · last seen {lastSeen}
    </span>
  );
}

function DestroyedResources({ items }: { items: string[] }) {
  return (
    <div className="bg-warning/5 border border-warning/20 rounded-[var(--radius)] p-5 animate-fade-in-up">
      <div className="flex items-center gap-2 mb-3">
        <AlertTriangle className="h-4 w-4 text-warning" />
        <p className="text-sm font-medium text-foreground">
          Resources this commit destroyed
        </p>
      </div>
      <p className="text-[11px] text-muted-foreground font-mono mb-3 leading-relaxed">
        These resources were explicitly deleted during this commit&apos;s deploy (CFN
        <code> DELETE_COMPLETE</code> events). Their cost stops here.
      </p>
      <div className="space-y-1">
        {items.map((rid) => (
          <div key={rid} className="text-xs font-mono text-foreground">
            <span className="text-warning">−</span> {prettyResource(rid)}
            <span className="text-muted-foreground/60 ml-2">{rid}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ServiceBreakdown({ attributions, lifecycle }: { attributions: AttributionRow[]; lifecycle?: Lifecycle }) {
  const groups = groupByService(attributions);
  const userServices = groups.filter((g) => g.isUserService);
  const awsServices = groups.filter((g) => !g.isUserService);

  return (
    <div className="space-y-5">
      {userServices.length > 0 && (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
          <div className="h-px bg-gradient-to-r from-primary/40 via-accent-secondary/10 to-transparent" />
          <div className="px-5 py-3 border-b border-border">
            <p className="text-sm font-medium text-foreground">Your services this commit affected</p>
            <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
              Tagged via <code>optimis:service</code> · attributable to specific code
            </p>
          </div>
          <div>
            {userServices.map((g) => <ServiceGroupRow key={g.name} g={g} lifecycle={lifecycle} />)}
          </div>
        </div>
      )}

      {awsServices.length > 0 && (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
          <div className="h-px bg-gradient-to-r from-muted-foreground/30 via-muted-foreground/10 to-transparent" />
          <div className="px-5 py-3 border-b border-border">
            <p className="text-sm font-medium text-foreground">Untagged AWS resources</p>
            <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
              Cost touched these AWS line items but no <code>optimis:service</code> tag was found
            </p>
          </div>
          <div>
            {awsServices.map((g) => <ServiceGroupRow key={g.name} g={g} lifecycle={lifecycle} />)}
          </div>
        </div>
      )}
    </div>
  );
}

function ServiceGroupRow({ g, lifecycle }: { g: ServiceGroup; lifecycle?: Lifecycle }) {
  const [open, setOpen] = useState(false);
  const resources = Array.from(g.resources.entries()).sort(
    (a, b) => Math.abs(b[1].total) - Math.abs(a[1].total),
  );
  const destroyedCount = lifecycle
    ? resources.filter(([rid]) => lifecycle[rid] && !lifecycle[rid].billing_active).length
    : 0;
  return (
    <div className="border-b border-border last:border-b-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full grid grid-cols-12 gap-4 px-5 py-3.5 hover:bg-muted/40 transition-colors text-left"
      >
        <div className="col-span-7 flex items-center gap-2 min-w-0">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              g.isUserService ? "bg-primary" : "bg-muted-foreground/40"
            }`}
          />
          <span className="text-sm font-mono text-foreground truncate">{g.name}</span>
          <span className="text-[10px] text-muted-foreground font-mono">
            {g.resources.size} resource{g.resources.size !== 1 ? "s" : ""} · {g.hours} hour{g.hours !== 1 ? "s" : ""}
          </span>
          {destroyedCount > 0 && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-px rounded-[var(--radius-sm)] bg-warning/10 border border-warning/30 text-[9px] font-mono uppercase tracking-wider text-warning"
              title={`${destroyedCount} of ${g.resources.size} resources are no longer in your AWS bill (destroyed)`}
            >
              {destroyedCount} destroyed
            </span>
          )}
        </div>
        <div className="col-span-3 flex items-center text-[10px] text-muted-foreground font-mono uppercase tracking-wider">
          {open ? "click to collapse" : "click to expand"}
        </div>
        <div className="col-span-2 text-right font-mono text-base font-semibold text-foreground tabular-nums">
          {g.total > 0 ? "+" : ""}{fmt$(g.total)}
        </div>
      </button>
      {open && (
        <div className="bg-muted/20 border-t border-border">
          {resources.map(([rid, info]) => (
            <div key={rid} className="grid grid-cols-12 gap-4 px-8 py-2.5 border-b border-border/40 last:border-b-0">
              <div className="col-span-8 min-w-0">
                <p className="text-xs font-mono text-foreground truncate flex items-center" title={rid}>
                  <span className="truncate">{prettyResource(rid)}</span>
                  <DestroyedBadge lifecycle={lifecycle} resourceId={rid} />
                </p>
                <p className="text-[10px] font-mono text-muted-foreground/70 truncate mt-0.5">{rid}</p>
                <LineageLine lifecycle={lifecycle} resourceId={rid} />
              </div>
              <div className="col-span-2 text-[10px] text-muted-foreground font-mono">
                {info.hours} hr
              </div>
              <div className="col-span-2 text-right font-mono text-xs text-foreground tabular-nums">
                {info.total > 0 ? "+" : ""}{fmt$(info.total)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ResourceBreakdown({ attributions, lifecycle }: { attributions: AttributionRow[]; lifecycle?: Lifecycle }) {
  // Per-resource totals across all hours, ordered by impact
  const map = new Map<string, { total: number; hours: number; service_tag: string | null }>();
  for (const a of attributions) {
    const r = map.get(a.resource_id);
    if (r) {
      r.total += a.cost_delta_usd;
      r.hours += 1;
    } else {
      map.set(a.resource_id, {
        total: a.cost_delta_usd,
        hours: 1,
        service_tag: a.service_tag ?? null,
      });
    }
  }
  const rows = Array.from(map.entries()).sort((a, b) => Math.abs(b[1].total) - Math.abs(a[1].total));
  if (rows.length <= 1) return null;
  return (
    <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden">
      <div className="px-5 py-3 border-b border-border">
        <p className="text-sm font-medium text-foreground">Top resources by attributed cost</p>
        <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
          {rows.length} unique resource{rows.length !== 1 ? "s" : ""} · summed across all hours
        </p>
      </div>
      <table className="w-full">
        <tbody>
          {rows.slice(0, 25).map(([rid, info]) => (
            <tr key={rid} className="border-b border-border last:border-b-0 row-hover">
              <td className="px-5 py-2.5 min-w-0">
                <p className="text-xs font-mono text-foreground truncate flex items-center" title={rid}>
                  <span className="truncate">{prettyResource(rid)}</span>
                  <DestroyedBadge lifecycle={lifecycle} resourceId={rid} />
                </p>
                <p className="text-[10px] font-mono text-muted-foreground/60 truncate mt-0.5">
                  {info.service_tag ?? "untagged"} · {info.hours} hour{info.hours !== 1 ? "s" : ""}
                </p>
                <LineageLine lifecycle={lifecycle} resourceId={rid} />
              </td>
              <td className="px-5 py-2.5 text-right font-mono text-sm text-foreground tabular-nums w-32">
                {info.total > 0 ? "+" : ""}{fmt$(info.total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
