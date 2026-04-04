"use client";

import { useEffect, useState } from "react";
import { api, type PREstimate } from "@/lib/api";
import { fmt$, fmtDate } from "@/lib/utils";
import { CheckCircle, XCircle, MessageSquare } from "lucide-react";

export default function EstimatesPage() {
  const [estimates, setEstimates] = useState<PREstimate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.estimates.list()
      .then(setEstimates)
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const pass = estimates.filter(e => e.gate_status === "pass").length;
  const fail = estimates.filter(e => e.gate_status === "fail").length;

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-zinc-900">PR Impact Log</h1>
        <p className="text-sm text-zinc-500 mt-1">Estimated cost delta for every pull request analyzed by the GitHub Action.</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">PRs Analyzed</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">{estimates.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Gate Passed</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{pass}</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Gate Failed</p>
          <p className="text-2xl font-bold text-red-600 mt-1">{fail}</p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700 mb-6">{error}</div>
      )}

      {loading ? (
        <div className="text-zinc-500 text-sm animate-pulse">Loading PR estimates…</div>
      ) : (
        <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Pull Request</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">Estimated Δ/mo</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">Actual Δ/mo</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Gate</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Comment</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Estimated At</th>
              </tr>
            </thead>
            <tbody>
              {estimates.map(e => (
                <tr key={e.id} className="border-b border-zinc-100 hover:bg-zinc-50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-zinc-900">{e.repo}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">PR #{e.pr_number}</p>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {e.total_delta_usd != null ? (
                      <span className={`text-sm font-semibold ${e.total_delta_usd > 0 ? "text-red-600" : "text-emerald-600"}`}>
                        {e.total_delta_usd > 0 ? "+" : ""}{fmt$(e.total_delta_usd, 0)}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {e.actual_delta_usd != null ? (
                      <span className={`text-sm font-semibold ${e.actual_delta_usd > 0 ? "text-red-600" : "text-emerald-600"}`}>
                        {e.actual_delta_usd > 0 ? "+" : ""}{fmt$(e.actual_delta_usd, 0)}
                      </span>
                    ) : <span className="text-zinc-400 text-sm">pending</span>}
                  </td>
                  <td className="px-6 py-4">
                    {e.gate_status === "pass" ? (
                      <span className="flex items-center gap-1.5 text-emerald-600 text-xs font-medium">
                        <CheckCircle className="h-3.5 w-3.5" /> Pass
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-red-600 text-xs font-medium">
                        <XCircle className="h-3.5 w-3.5" /> Fail
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {e.comment_posted ? (
                      <span className="flex items-center gap-1.5 text-zinc-500 text-xs">
                        <MessageSquare className="h-3.5 w-3.5" /> Posted
                      </span>
                    ) : (
                      <span className="text-zinc-400 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm text-zinc-500">
                    {fmtDate(e.estimated_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {estimates.length === 0 && (
            <p className="text-center text-zinc-400 text-sm py-8">No PR estimates yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
