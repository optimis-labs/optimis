"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart2, GitCommit, Settings, Zap, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/dashboard", label: "Cost Overview", icon: BarChart2, exact: true },
  { href: "/dashboard/commits", label: "Commit Attribution", icon: GitCommit },
  { href: "/dashboard/estimates", label: "PR Impact Log", icon: FileText },
  { href: "/dashboard/settings", label: "Service Registry", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-56 shrink-0 border-r border-zinc-200 bg-white flex flex-col h-screen sticky top-0">
      <div className="px-4 py-5 border-b border-zinc-200">
        <div className="flex items-center gap-2">
          <Zap className="h-5 w-5 text-violet-600" />
          <span className="font-semibold text-zinc-900 text-sm tracking-tight">CostCast</span>
        </div>
        <p className="text-[11px] text-zinc-500 mt-0.5">Acme Corp demo</p>
      </div>

      <nav className="flex-1 px-2 py-4 space-y-0.5">
        {nav.map(({ href, label, icon: Icon, exact }) => {
          const active = exact ? pathname === href : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                active
                  ? "bg-violet-50 text-violet-700 font-medium"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="px-4 py-3 border-t border-zinc-200">
        <p className="text-[11px] text-zinc-400">Seed data · 90 days</p>
      </div>
    </aside>
  );
}
