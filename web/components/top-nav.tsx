"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GitBranch, ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { api, type ConnectedRepo } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { UserMenu } from "@/components/user-menu";

export function TopNav() {
  return (
    <Suspense fallback={<div className="h-16 border-b border-border bg-card/80 backdrop-blur-sm" />}>
      <TopNavContent />
    </Suspense>
  );
}

function TopNavContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const [repos, setRepos] = useState<ConnectedRepo[]>([]);
  const [awsConnected, setAwsConnected] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);

  const selectedRepo = searchParams.get("repo") ?? "";

  useEffect(() => {
    if (authLoading || !accessToken) return;
    api.repos.list().then((nextRepos) => {
      setRepos(nextRepos);
      if (!selectedRepo && nextRepos.length > 0 && pathname !== "/repos") {
        const next = new URLSearchParams(searchParams.toString());
        next.set("repo", nextRepos[0].github_full_name);
        router.replace(`${pathname}?${next.toString()}`);
      }
    }).catch(() => setRepos([]));
    api.aws.status().then((s) => setAwsConnected(s.connected)).catch(() => setAwsConnected(null));
  }, [authLoading, accessToken, pathname, router, searchParams, selectedRepo]);

  function selectRepo(full: string) {
    setOpen(false);
    const next = new URLSearchParams(searchParams.toString());
    next.set("repo", full);
    router.replace(`${pathname}?${next.toString()}`);
  }

  const navItems = [
    { href: "/dashboard", label: "Overview" },
    { href: "/repos", label: "Repos" },
  ];

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-border bg-card/85 backdrop-blur-sm">
      <div className="h-px bg-gradient-to-r from-primary/40 via-accent-secondary/15 to-transparent" />
      <div className="h-full px-6 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center group">
          <svg
            width="220"
            height="44"
            viewBox="0 0 600 200"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="optimis"
          >
            <defs>
              <filter id="glow-wordmark" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="coloredBlur"/>
                <feMerge>
                  <feMergeNode in="coloredBlur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
            </defs>
            <polyline
              points="20,100 80,100 100,100 120,40 140,160 160,90 180,100 220,100"
              fill="none"
              stroke="#00f5a0"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter="url(#glow-wordmark)"
            />
            <text
              x="240"
              y="120"
              fontFamily="Georgia, 'Times New Roman', serif"
              fontSize="72"
              fill="#e6e6e6"
              letterSpacing="2"
            >
              optimis
            </text>
          </svg>
        </Link>

        {accessToken && repos.length > 0 && (
          <div className="relative">
            <button
              onClick={() => setOpen(!open)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-muted/30 hover:bg-muted/60 transition-colors text-sm"
            >
              <GitBranch className="h-3.5 w-3.5 text-primary" />
              <span className="font-mono text-foreground">
                {selectedRepo || "Select repo"}
              </span>
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </button>
            {open && (
              <div className="absolute top-full left-0 mt-1 w-72 bg-card border border-border rounded-[var(--radius-sm)] shadow-lg overflow-hidden z-40">
                {repos.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => selectRepo(r.github_full_name)}
                    className={cn(
                      "w-full px-3 py-2 text-left text-sm font-mono hover:bg-muted transition-colors flex items-center gap-2",
                      r.github_full_name === selectedRepo && "bg-primary/5 text-primary",
                    )}
                  >
                    <GitBranch className="h-3 w-3 shrink-0" />
                    <span className="truncate">{r.github_full_name}</span>
                  </button>
                ))}
                <div className="border-t border-border">
                  <Link
                    href="/repos"
                    onClick={() => setOpen(false)}
                    className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex items-center gap-2"
                  >
                    <Plus className="h-3 w-3" />
                    Connect repo
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        <nav className="flex items-center gap-1">
          {navItems.map(({ href, label }) => {
            const active = pathname === href || (href === "/dashboard" && pathname.startsWith("/commits"));
            const target = selectedRepo ? `${href}?repo=${encodeURIComponent(selectedRepo)}` : href;
            return (
              <Link
                key={href}
                href={target}
                className={cn(
                  "px-3 py-1.5 rounded-[var(--radius-sm)] text-sm transition-colors",
                  active
                    ? "text-primary bg-primary/5"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <AwsBadge connected={awsConnected} />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

function AwsBadge({ connected }: { connected: boolean | null }) {
  if (connected === null) return null;
  if (connected) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-primary/5 border border-primary/20 text-[10px] font-mono uppercase tracking-wider text-primary">
        <span className="h-1.5 w-1.5 bg-primary rounded-full animate-pulse" />
        AWS
      </span>
    );
  }
  return (
    <Link
      href="/repos"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-warning/5 border border-warning/30 text-[10px] font-mono uppercase tracking-wider text-warning hover:bg-warning/10"
    >
      <span className="h-1.5 w-1.5 bg-warning rounded-full" />
      AWS not connected
    </Link>
  );
}
