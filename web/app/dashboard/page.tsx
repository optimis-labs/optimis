import Link from "next/link";
import { api, type ServiceCostSummary } from "@/lib/api";
import { fmt$, fmtPct } from "@/lib/utils";
import { Sparkline } from "@/components/sparkline";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";

function TrendBadge({ pct }: { pct: number }) {
  if (Math.abs(pct) < 1) return <span className="flex items-center gap-1 text-zinc-500 text-xs"><Minus className="h-3 w-3" /> {fmtPct(pct)}</span>;
  if (pct > 0) return <span className="flex items-center gap-1 text-red-600 text-xs"><TrendingUp className="h-3 w-3" /> {fmtPct(pct)}</span>;
  return <span className="flex items-center gap-1 text-emerald-600 text-xs"><TrendingDown className="h-3 w-3" /> {fmtPct(pct)}</span>;
}

function ServiceRow({ s }: { s: ServiceCostSummary }) {
  return (
    <tr className="border-b border-zinc-100 hover:bg-zinc-50 transition-colors">
      <td className="px-6 py-4">
        <Link href={`/dashboard/services/${s.service_id}`} className="font-medium text-zinc-900 hover:text-violet-700 transition-colors">
          {s.service_name}
        </Link>
        <p className="text-xs text-zinc-500 mt-0.5">{s.team}</p>
      </td>
      <td className="px-6 py-4 text-right font-mono text-sm text-zinc-900">{fmt$(s.total_usd)}</td>
      <td className="px-6 py-4 text-right">
        <TrendBadge pct={s.pct_change} />
      </td>
      <td className="px-6 py-4">
        <Sparkline data={s.sparkline} color={s.pct_change > 10 ? "#dc2626" : "#7c3aed"} />
      </td>
      <td className="px-6 py-4 text-right">
        <Link
          href={`/dashboard/services/${s.service_id}`}
          className="text-xs text-violet-600 hover:underline"
        >
          View →
        </Link>
      </td>
    </tr>
  );
}

export default async function CostOverviewPage() {
  let summaries: ServiceCostSummary[] = [];
  let error: string | null = null;
  try {
    summaries = await api.costs.overview("30d");
    summaries.sort((a, b) => b.total_usd - a.total_usd);
  } catch (e) {
    error = (e as Error).message;
  }

  const total = summaries.reduce((s, r) => s + r.total_usd, 0);

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-zinc-900">Cost Overview</h1>
        <p className="text-sm text-zinc-500 mt-1">Last 30 days · All services</p>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Total Spend</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">{fmt$(total)}</p>
          <p className="text-xs text-zinc-400 mt-0.5">30-day period</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Services</p>
          <p className="text-2xl font-bold text-zinc-900 mt-1">{summaries.length}</p>
          <p className="text-xs text-zinc-400 mt-0.5">tracked</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 px-5 py-4">
          <p className="text-xs text-zinc-500 font-medium uppercase tracking-wide">Cost Alerts</p>
          <p className="text-2xl font-bold text-red-600 mt-1">
            {summaries.filter(s => s.pct_change > 10).length}
          </p>
          <p className="text-xs text-zinc-400 mt-0.5">&gt;10% increase</p>
        </div>
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">
          Failed to load cost data: {error}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Service</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">30d Spend</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">vs Prior 30d</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Trend</th>
                <th className="px-6 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {summaries.map(s => <ServiceRow key={s.service_id} s={s} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
