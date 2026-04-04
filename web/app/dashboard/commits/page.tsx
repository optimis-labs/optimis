"use client";

import { useEffect, useState } from "react";
import { api, type CommitWithChange } from "@/lib/api";
import { fmt$, fmtDate } from "@/lib/utils";
import { TrendingDown, TrendingUp } from "lucide-react";

const CONFIDENCE_COLORS: Record<string, string> = {
  high: "bg-emerald-100 text-emerald-700",
  medium: "bg-amber-100 text-amber-700",
  low: "bg-zinc-100 text-zinc-600",
};

const CHANGE_TYPE_COLORS: Record<string, string> = {
  infra: "bg-violet-100 text-violet-700",
  application: "bg-sky-100 text-sky-700",
  config: "bg-emerald-100 text-emerald-700",
  mixed: "bg-amber-100 text-amber-700",
};

export default function CommitsPage() {
  const [commits, setCommits] = useState<CommitWithChange[]>([]);
  const [serviceFilter, setServiceFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.commits.list()
      .then(setCommits)
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const services = Array.from(new Set(commits.map(c => c.service_id)));
  const filtered = serviceFilter ? commits.filter(c => c.service_id === serviceFilter) : commits;

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-zinc-900">Commit Attribution</h1>
        <p className="text-sm text-zinc-500 mt-1">Every commit linked to the service it affected and its estimated cost impact.</p>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-6">
        <select
          value={serviceFilter}
          onChange={e => setServiceFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-zinc-200 text-sm bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-violet-500"
        >
          <option value="">All services</option>
          {services.map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700 mb-6">{error}</div>
      )}

      {loading ? (
        <div className="text-zinc-500 text-sm animate-pulse">Loading commits…</div>
      ) : (
        <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Commit</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Service</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Type</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">Δ Cost/mo</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Confidence</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Merged</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => (
                <tr key={`${c.sha}-${c.service_id}`} className="border-b border-zinc-100 hover:bg-zinc-50 transition-colors">
                  <td className="px-6 py-4 max-w-xs">
                    <p className="text-sm font-medium text-zinc-900 truncate">{c.message}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      <span className="font-mono">{c.sha.slice(0, 7)}</span> · {c.author}
                      {c.pr_number && <span className="ml-1">· PR #{c.pr_number}</span>}
                    </p>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-sm text-zinc-700">{c.service_id}</span>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${CHANGE_TYPE_COLORS[c.change_type] ?? "bg-zinc-100 text-zinc-600"}`}>
                      {c.change_type}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {c.estimated_delta_usd != null ? (
                      <span className={`flex items-center justify-end gap-1 text-sm font-semibold ${c.estimated_delta_usd > 0 ? "text-red-600" : "text-emerald-600"}`}>
                        {c.estimated_delta_usd > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                        {fmt$(Math.abs(c.estimated_delta_usd))}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="px-6 py-4">
                    {c.confidence ? (
                      <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${CONFIDENCE_COLORS[c.confidence] ?? "bg-zinc-100 text-zinc-600"}`}>
                        {c.confidence}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="px-6 py-4 text-sm text-zinc-500">
                    {c.merged_at ? fmtDate(c.merged_at) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <p className="text-center text-zinc-400 text-sm py-8">No commits found.</p>
          )}
        </div>
      )}
    </div>
  );
}
