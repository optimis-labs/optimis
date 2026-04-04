"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from "recharts";
import { api, type ServiceCostDetail, type CommitWithChange } from "@/lib/api";
import { fmt$, fmtDate, fmtShortDate } from "@/lib/utils";
import { ArrowLeft, TrendingUp, TrendingDown } from "lucide-react";

const RESOURCE_COLORS: Record<string, string> = {
  EC2: "#7c3aed",
  RDS: "#0ea5e9",
  Lambda: "#f59e0b",
  S3: "#10b981",
  SQS: "#f43f5e",
};

const CHANGE_TYPE_COLORS: Record<string, string> = {
  infra: "#7c3aed",
  application: "#0ea5e9",
  config: "#10b981",
  mixed: "#f59e0b",
};

export default function ServiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [detail, setDetail] = useState<ServiceCostDetail | null>(null);
  const [commits, setCommits] = useState<CommitWithChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState("30d");

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.costs.detail(id, range),
      api.commits.list({ service_id: id }),
    ])
      .then(([d, c]) => {
        setDetail(d);
        setCommits(c);
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [id, range]);

  if (loading) return <div className="p-8 text-zinc-500 text-sm animate-pulse">Loading…</div>;
  if (error) return <div className="p-8 text-red-600 text-sm">{error}</div>;
  if (!detail) return null;

  const timeSeries = detail.time_series.map(d => ({
    date: fmtShortDate(d.date),
    usd: d.amount_usd,
  }));

  const maxUsd = Math.max(...timeSeries.map(d => d.usd));

  return (
    <div className="p-8">
      <Link href="/dashboard" className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 mb-6 transition-colors">
        <ArrowLeft className="h-4 w-4" /> Back to overview
      </Link>

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-zinc-900">{detail.service_name}</h1>
        <p className="text-sm text-zinc-500 mt-1">{range} cost detail</p>
      </div>

      {/* Range selector */}
      <div className="flex gap-2 mb-6">
        {["7d", "30d", "90d"].map(r => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              range === r
                ? "bg-violet-600 text-white"
                : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Period Spend</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">
            {fmt$(detail.time_series.reduce((s, d) => s + d.amount_usd, 0))}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">30d Baseline</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">
            {detail.cost_baseline ? fmt$(detail.cost_baseline) : "—"}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Attributed Commits</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">{commits.length}</p>
        </div>
      </div>

      {/* Time series chart */}
      <div className="bg-white rounded-xl border border-zinc-200 p-6 mb-6">
        <h2 className="text-sm font-semibold text-zinc-900 mb-4">Daily Cost</h2>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={timeSeries}>
            <defs>
              <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.15} />
                <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis tickFormatter={(v: number) => `$${v.toFixed(0)}`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
            <Tooltip
              formatter={(v) => [fmt$(Number(v), 2), "Daily cost"]}
              contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e4e4e7" }}
            />
            <Area
              type="monotone"
              dataKey="usd"
              stroke="#7c3aed"
              strokeWidth={2}
              fill="url(#grad)"
              dot={(props) => {
                const { cx, cy, payload } = props;
                if (payload.usd >= maxUsd * 0.9) {
                  return <circle key={cx} cx={cx} cy={cy} r={4} fill="#dc2626" strokeWidth={0} />;
                }
                return <circle key={cx} cx={cx} cy={cy} r={0} />;
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-6">
        {/* Resource breakdown */}
        <div className="bg-white rounded-xl border border-zinc-200 p-6">
          <h2 className="text-sm font-semibold text-zinc-900 mb-4">Resource Breakdown</h2>
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={detail.resource_breakdown} layout="vertical">
              <XAxis type="number" tickFormatter={(v: number) => `$${v.toFixed(0)}`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis dataKey="resource_type" type="category" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={52} />
              <Tooltip formatter={(v) => [fmt$(Number(v), 2), ""]} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e4e4e7" }} />
              <Bar dataKey="total_usd" radius={[0, 4, 4, 0]}>
                {detail.resource_breakdown.map(r => (
                  <Cell key={r.resource_type} fill={RESOURCE_COLORS[r.resource_type] ?? "#a1a1aa"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Commit attribution */}
        <div className="bg-white rounded-xl border border-zinc-200 p-6">
          <h2 className="text-sm font-semibold text-zinc-900 mb-4">Attributed Commits</h2>
          {commits.length === 0 ? (
            <p className="text-sm text-zinc-400">No commits attributed to this service.</p>
          ) : (
            <div className="space-y-3 max-h-44 overflow-y-auto pr-1">
              {commits.map(c => (
                <div key={c.sha} className="text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-zinc-900 font-medium leading-snug line-clamp-2">{c.message}</p>
                    {c.estimated_delta_usd != null && (
                      <span className={`shrink-0 flex items-center gap-0.5 font-semibold ${c.estimated_delta_usd > 0 ? "text-red-600" : "text-emerald-600"}`}>
                        {c.estimated_delta_usd > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {fmt$(Math.abs(c.estimated_delta_usd))}/mo
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-400 mt-0.5">{c.author} · {c.merged_at ? fmtDate(c.merged_at) : "—"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
