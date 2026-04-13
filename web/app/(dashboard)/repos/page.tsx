"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, type ConnectedRepo } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { Plus, Trash2, GitBranch, RefreshCw, Check, Sparkles, X } from "lucide-react";

export default function ReposPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading repos...</div>}>
      <ReposPageContent />
    </Suspense>
  );
}

function ReposPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [repos, setRepos] = useState<ConnectedRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [repoName, setRepoName] = useState("");
  const [branch, setBranch] = useState("main");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [syncing, setSyncing] = useState<number | null>(null);

  function findExistingRepo(repoFullName: string, nextRepos: ConnectedRepo[] = repos) {
    const normalized = repoFullName.trim().toLowerCase();
    return nextRepos.find((repo) => repo.github_full_name.toLowerCase() === normalized) ?? null;
  }

  function routeToRepoDashboard(repoFullName: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set("repo", repoFullName);
    router.replace(`/dashboard?${next.toString()}`);
  }

  async function load() {
    if (!accessToken) {
      setRepos([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setRepos(await api.repos.list());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, accessToken]);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    const normalizedRepo = repoName.trim();
    const existingRepo = findExistingRepo(normalizedRepo);
    if (existingRepo) {
      setShowForm(false);
      setRepoName("");
      setBranch(existingRepo.github_default_branch ?? "main");
      routeToRepoDashboard(existingRepo.github_full_name);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await api.repos.connect(normalizedRepo, branch.trim());
      setRepoName("");
      setBranch("main");
      setShowForm(false);
      await load();
      routeToRepoDashboard(normalizedRepo);
    } catch (e) {
      const message = (e as Error).message;
      if (message.includes("409") && message.includes("already connected")) {
        const nextRepos = await api.repos.list().catch(() => repos);
        const duplicateRepo = findExistingRepo(normalizedRepo, nextRepos);
        if (duplicateRepo) {
          setRepos(nextRepos);
          setShowForm(false);
          setRepoName("");
          setBranch(duplicateRepo.github_default_branch ?? "main");
          routeToRepoDashboard(duplicateRepo.github_full_name);
          return;
        }
      }
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSync(id: number) {
    setSyncing(id);
    try {
      await api.repos.sync(id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(null);
    }
  }

  async function handleDisconnect(id: number) {
    if (!confirm("Disconnect this repo?")) return;
    setDeleting(id);
    try {
      const disconnectedRepo = repos.find((repo) => repo.id === id);
      await api.repos.disconnect(id);
      if (disconnectedRepo && selectedRepo === disconnectedRepo.github_full_name) {
        const remainingRepos = repos.filter((repo) => repo.id !== id);
        const next = new URLSearchParams(searchParams.toString());
        if (remainingRepos.length > 0) {
          next.set("repo", remainingRepos[0].github_full_name);
        } else {
          next.delete("repo");
        }
        router.replace(`/repos${next.toString() ? `?${next.toString()}` : ""}`);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="p-8 max-w-[1400px]">
      <div className="mb-8 flex items-start justify-between animate-fade-in-up stagger-1">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
            <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">
              Integrations
            </span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">
            Connected Repos
          </h1>
          <p className="text-sm text-muted-foreground mt-1 font-mono">
            GitHub repositories linked to your organization
          </p>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] transition-all"
        >
          <Plus className="h-4 w-4" /> Connect Repo
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleConnect}
          className="bg-card rounded-[var(--radius)] border border-primary/20 p-6 mb-6 space-y-4 animate-fade-in-up relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary via-accent-secondary/30 to-transparent" />
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Connect a GitHub Repository
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">
                Repository (owner/name)
              </label>
              <input
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                required
                placeholder="acme/backend"
                className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">
                Default Branch
              </label>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] disabled:opacity-50 transition-all"
          >
            {saving ? "Connecting..." : "Connect"}
          </button>
        </form>
      )}

      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">
          {error}
        </div>
      )}

      {authLoading || loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">
          Loading repos...
        </div>
      ) : repos.length === 0 ? (
        <div className="bg-card rounded-[var(--radius)] border border-border p-12 text-center animate-fade-in-up stagger-2">
          <GitBranch className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground font-mono">
            No repos connected yet
          </p>
          <p className="text-xs text-muted-foreground/60 font-mono mt-1">
            Connect a GitHub repo to start tracking costs
          </p>
        </div>
      ) : (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-2 relative">
          <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
          <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">
              Repositories
            </span>
            <span className="ml-auto text-[10px] text-muted-foreground font-mono">
              {repos.length} connected
            </span>
          </div>
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">
                  Repository
                </th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">
                  Branch
                </th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">
                  Connected
                </th>
                <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Actions</th>
              </tr>
            </thead>
            <tbody>
              {repos.map((r, i) => (
                <tr
                  key={r.id}
                  className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(i + 1, 8)}`}
                >
                  <td className="px-6 py-4">
                    <p className={`text-sm font-medium font-mono ${selectedRepo === r.github_full_name ? "text-primary" : "text-foreground"}`}>
                      {r.github_full_name}
                    </p>
                    {r.is_demo && (
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5 inline-flex items-center gap-1.5">
                        <Sparkles className="h-3 w-3 text-primary" />
                        Built-in demo repo
                      </p>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-0.5 bg-secondary text-muted-foreground rounded-[var(--radius-sm)] text-[11px] font-mono border border-border">
                      {r.github_default_branch ?? "main"}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-muted-foreground font-mono">
                    {new Date(r.connected_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => {
                          const next = new URLSearchParams(searchParams.toString());
                          next.set("repo", r.github_full_name);
                          router.replace(`/dashboard?${next.toString()}`);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-[10px] font-mono uppercase tracking-wider border transition-colors ${
                          selectedRepo === r.github_full_name
                            ? "bg-primary/10 text-primary border-primary/20"
                            : "bg-secondary text-muted-foreground border-border hover:text-foreground hover:border-primary/30"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {selectedRepo === r.github_full_name ? "Active" : "Use"}
                      </button>
                      <button
                        onClick={() => handleSync(r.id)}
                        disabled={syncing === r.id}
                        className="text-muted-foreground hover:text-primary transition-colors disabled:opacity-50 p-1"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncing === r.id ? "animate-spin" : ""}`} />
                      </button>
                      <button
                        onClick={() => handleDisconnect(r.id)}
                        disabled={deleting === r.id || r.is_demo}
                        className="text-muted-foreground hover:text-red-400 transition-colors disabled:opacity-50 p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
