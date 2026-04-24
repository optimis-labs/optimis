"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BarChart2, GitBranch, GitCommit, Settings, FileText, Activity, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { UserMenu } from "@/components/user-menu";
import { RepoSwitcher } from "@/components/repo-switcher";

const nav = [
  { href: "/dashboard", label: "Cost Overview", icon: BarChart2, exact: true },
  { href: "/spend", label: "Attribution", icon: Target },
  { href: "/commits", label: "Commits", icon: GitCommit },
  { href: "/estimates", label: "PR Impact", icon: FileText },
  { href: "/repos", label: "Repos", icon: GitBranch },
  { href: "/settings", label: "Services", icon: Settings },
];

export function Sidebar() {
  return (
    <Suspense fallback={<aside className="w-60 shrink-0 bg-card/80 backdrop-blur-sm flex flex-col h-screen sticky top-0 border-r border-border relative" />}>
      <SidebarContent />
    </Suspense>
  );
}

function SidebarContent() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const repo = searchParams.get("repo");

  return (
    <aside className="w-60 shrink-0 bg-card/80 backdrop-blur-sm flex flex-col h-screen sticky top-0 border-r border-border relative">
      {/* Green gradient line on right edge */}
      <div className="absolute right-0 top-0 bottom-0 w-px bg-gradient-to-b from-primary/0 via-primary/30 to-primary/0" />

      {/* Logo */}
      <div className="px-5 py-6 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="h-8 w-8 bg-primary/10 border border-primary/30 rounded-[var(--radius-sm)] flex items-center justify-center">
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <div className="absolute -top-0.5 -right-0.5 h-2 w-2 bg-primary rounded-full animate-pulse" />
          </div>
          <div>
            <span className="font-mono font-bold text-foreground text-base tracking-tight">
              optimis<span className="text-primary">.</span>
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="h-px w-3 bg-gradient-to-r from-primary to-accent-secondary opacity-60" />
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Cloud Costs</span>
            </div>
          </div>
        </div>
      </div>

      <RepoSwitcher />

      {/* Navigation */}
      <nav className="flex-1 px-3 py-5 space-y-1">
        <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono px-3 mb-3">Navigation</p>
        {nav.map(({ href, label, icon: Icon, exact }) => {
          const active = exact ? pathname === href : pathname.startsWith(href);
          const target = repo ? `${href}?repo=${encodeURIComponent(repo)}` : href;
          return (
            <Link
              key={href}
              href={target}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-sm)] text-sm transition-all duration-200 group relative",
                active
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              {active && (
                <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 bg-primary rounded-r-sm" />
              )}
              <Icon className={cn(
                "h-4 w-4 shrink-0 transition-colors",
                active ? "text-primary" : "text-muted-foreground group-hover:text-primary/60"
              )} />
              <span>{label}</span>
              {active && (
                <div className="ml-auto h-1.5 w-1.5 bg-primary rounded-full" />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-border">
        <UserMenu />
      </div>
    </aside>
  );
}
