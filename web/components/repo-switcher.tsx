"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GitBranch } from "lucide-react";
import { api, type ConnectedRepo } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";

export function RepoSwitcher() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const [repos, setRepos] = useState<ConnectedRepo[]>([]);

  const selectedRepo = searchParams.get("repo") ?? "";

  useEffect(() => {
    if (authLoading || !accessToken) return;
    api.repos.list().then((nextRepos) => {
      setRepos(nextRepos);
      if (!selectedRepo && nextRepos.length > 0) {
        const next = new URLSearchParams(searchParams.toString());
        const demoRepo = nextRepos.find((repo) => repo.is_demo);
        next.set("repo", (demoRepo ?? nextRepos[0]).github_full_name);
        router.replace(`${pathname}?${next.toString()}`);
      }
    }).catch(() => {
      setRepos([]);
    });
  }, [authLoading, accessToken, pathname, router, searchParams, selectedRepo]);

  if (!accessToken) return null;

  return (
    <div className="px-3 pt-4">
      <div className="rounded-[var(--radius)] border border-border bg-muted/30 p-3">
        <div className="flex items-center gap-2 mb-2">
          <GitBranch className="h-3.5 w-3.5 text-primary" />
          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Active Repo</span>
        </div>
        <select
          value={selectedRepo}
          onChange={(e) => {
            const next = new URLSearchParams(searchParams.toString());
            next.set("repo", e.target.value);
            router.replace(`${pathname}?${next.toString()}`);
          }}
          className="w-full px-3 py-2 rounded-[var(--radius-sm)] border border-border text-sm bg-card text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary/50"
        >
          {repos.length === 0 ? (
            <option value="">No repos connected</option>
          ) : (
            repos.map((repo) => (
              <option key={repo.id} value={repo.github_full_name}>
                {repo.is_demo ? `${repo.github_full_name} (Demo)` : repo.github_full_name}
              </option>
            ))
          )}
        </select>
      </div>
    </div>
  );
}
