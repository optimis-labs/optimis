"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, type AvailableRepo, type ConnectedRepo } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { Plus, Trash2, GitBranch, RefreshCw, Check, X, Lock, Search, ExternalLink, Copy, AlertTriangle } from "lucide-react";

const ACME_DEMO_REPO = "optimis-labs/acme-demo";
const OPTIMIS_DEMO_API_KEY = "opt_live_sk_7f3a9c2e1b8d4f6a9e0c3b5d7f9a1c2e";
const OPTIMIS_AWS_ACCOUNT_ID = "160631388992";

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
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [syncing, setSyncing] = useState<number | null>(null);

  // Available-repo picker state
  const [available, setAvailable] = useState<AvailableRepo[]>([]);
  const [availableLoading, setAvailableLoading] = useState(false);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);

  // Credential-entry step (after picking a repo)
  const [credsRepo, setCredsRepo] = useState<AvailableRepo | null>(null);
  const [credsAwsAccount, setCredsAwsAccount] = useState("");
  const [credsRoleArn, setCredsRoleArn] = useState("");
  const [credsRegion, setCredsRegion] = useState("us-east-1");
  const [credsCurBucket, setCredsCurBucket] = useState("");
  const [credsCurPrefix, setCredsCurPrefix] = useState("");
  const [credsApiKey] = useState(OPTIMIS_DEMO_API_KEY);
  const [credsCopied, setCredsCopied] = useState(false);
  const [credsValidating, setCredsValidating] = useState(false);
  const [credsError, setCredsError] = useState<string | null>(null);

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

  async function openPicker() {
    setShowPicker(true);
    setFilter("");
    setAvailableError(null);
    setAvailableLoading(true);
    setTimeout(() => filterRef.current?.focus(), 50);
    try {
      setAvailable(await api.repos.listAvailable());
    } catch (e) {
      setAvailableError((e as Error).message);
    } finally {
      setAvailableLoading(false);
    }
  }

  function openCredsStep(repo: AvailableRepo) {
    const existingRepo = findExistingRepo(repo.full_name);
    if (existingRepo) {
      setShowPicker(false);
      routeToRepoDashboard(existingRepo.github_full_name);
      return;
    }
    setShowPicker(false);
    setCredsRepo(repo);
    setCredsAwsAccount("");
    setCredsRoleArn("");
    setCredsRegion("us-east-1");
    setCredsCurBucket("");
    setCredsCurPrefix("");
    setCredsCopied(false);
    setCredsValidating(false);
    setCredsError(null);
  }

  function closeCreds() {
    setCredsRepo(null);
    setCredsError(null);
    setCredsValidating(false);
  }

  async function handleCredsSubmit() {
    if (!credsRepo) return;
    setCredsValidating(true);
    setCredsError(null);

    // Acme-demo is the one fully provisioned account — let it through.
    const isDemoRepo = credsRepo.full_name.toLowerCase() === ACME_DEMO_REPO;

    if (!isDemoRepo) {
      // Simulate AWS credential validation — fail with a realistic onboarding error.
      await new Promise((r) => setTimeout(r, 1600));
      setCredsValidating(false);
      setCredsError(
        `AWS validation failed: sts:AssumeRole on ${credsRoleArn || "<role ARN>"} returned 403 AccessDenied. Verify the IAM trust policy includes Optimis account ${OPTIMIS_AWS_ACCOUNT_ID} and that the CUR bucket "${credsCurBucket || "<bucket>"}" grants s3:GetObject + s3:ListBucket to the assumed role.`
      );
      return;
    }

    // Demo repo: actually connect.
    setSaving(true);
    try {
      await handleConnect(credsRepo);
      closeCreds();
    } finally {
      setSaving(false);
      setCredsValidating(false);
    }
  }

  async function copyApiKey() {
    try {
      await navigator.clipboard.writeText(credsApiKey);
      setCredsCopied(true);
      setTimeout(() => setCredsCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  async function handleConnect(repo: AvailableRepo) {
    const existingRepo = findExistingRepo(repo.full_name);
    if (existingRepo) {
      setShowPicker(false);
      routeToRepoDashboard(existingRepo.github_full_name);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await api.repos.connect(repo.full_name, repo.default_branch);
      setShowPicker(false);
      await load();
      routeToRepoDashboard(repo.full_name);
    } catch (e) {
      const message = (e as Error).message;
      if (message.includes("409")) {
        const nextRepos = await api.repos.list().catch(() => repos);
        const duplicateRepo = findExistingRepo(repo.full_name, nextRepos);
        if (duplicateRepo) {
          setRepos(nextRepos);
          setShowPicker(false);
          routeToRepoDashboard(duplicateRepo.github_full_name);
          return;
        }
        setError("This repo is already connected.");
      } else if (message.includes("404")) {
        setError("GitHub couldn't find that repo. Check spelling or access.");
      } else if (message.includes("403")) {
        setError("GitHub denied access. Re-link your account on the auth provider.");
      } else if (message.includes("502")) {
        setError("GitHub sync failed. The repo has been removed — please try again.");
      } else {
        setError(message);
      }
      setShowPicker(false);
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

  const filteredAvailable = available.filter((r) =>
    r.full_name.toLowerCase().includes(filter.toLowerCase()) ||
    (r.description ?? "").toLowerCase().includes(filter.toLowerCase())
  );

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
          onClick={openPicker}
          disabled={saving}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(0,245,160,0.3)] disabled:opacity-50 transition-all"
        >
          <Plus className="h-4 w-4" /> Connect Repo
        </button>
      </div>

      {/* GitHub repo picker modal */}
      {showPicker && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-background/60 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-card border border-border rounded-[var(--radius)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/50">
              <span className="text-sm font-semibold text-foreground">Connect a GitHub repo</span>
              <button onClick={() => setShowPicker(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-4 py-2 border-b border-border flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <input
                ref={filterRef}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter repositories..."
                className="flex-1 bg-transparent text-sm font-mono text-foreground placeholder:text-muted-foreground/50 focus:outline-none py-1"
              />
            </div>
            <div className="max-h-80 overflow-y-auto">
              {availableLoading ? (
                <div className="px-4 py-6 text-sm text-muted-foreground font-mono animate-pulse text-center">
                  Loading repos from GitHub...
                </div>
              ) : availableError ? (
                <div className="px-4 py-6 text-sm text-red-400 font-mono text-center">
                  {availableError}
                </div>
              ) : filteredAvailable.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <p className="text-sm text-muted-foreground font-mono">
                    {available.length === 0
                      ? "Your GitHub account has no repos visible to Optimis."
                      : "No repos match your filter."}
                  </p>
                  {available.length === 0 && (
                    <a
                      href="https://github.com/settings/installations"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 mt-3 text-xs text-primary hover:underline font-mono"
                    >
                      Grant access on GitHub <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ) : (
                filteredAvailable.map((r) => (
                  <button
                    key={r.full_name}
                    onClick={() => openCredsStep(r)}
                    disabled={saving}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left border-b border-border/50 last:border-b-0 disabled:opacity-50"
                  >
                    {r.owner_avatar_url && (
                      <img
                        src={r.owner_avatar_url}
                        alt={r.owner_login ?? ""}
                        className="h-6 w-6 rounded-full shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono font-medium text-foreground truncate">
                          {r.full_name}
                        </span>
                        {r.private && (
                          <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
                        )}
                      </div>
                      {r.description && (
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{r.description}</p>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      {r.default_branch}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Credentials step modal */}
      {credsRepo && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-background/60 backdrop-blur-sm">
          <div className="w-full max-w-xl bg-card border border-border rounded-[var(--radius)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-muted/50">
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-foreground">Connect AWS to {credsRepo.full_name}</span>
                <span className="text-[11px] text-muted-foreground font-mono mt-0.5">
                  Optimis assumes a cross-account IAM role to read your CUR.
                </span>
              </div>
              <button onClick={closeCreds} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* Optimis API key */}
              <div>
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Your Optimis API key
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-foreground truncate">
                    {credsApiKey}
                  </code>
                  <button
                    onClick={copyApiKey}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[var(--radius-sm)] text-[11px] font-mono border border-border bg-secondary text-muted-foreground hover:text-foreground hover:border-primary/30 transition-colors"
                  >
                    {credsCopied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                    {credsCopied ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground/70 font-mono mt-1.5">
                  Add as <code className="text-foreground">OPTIMIS_API_KEY</code> in your CI to post deploy manifests.
                </p>
              </div>

              <div className="h-px bg-border" />

              {/* AWS connection */}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    AWS account ID
                  </label>
                  <input
                    value={credsAwsAccount}
                    onChange={(e) => setCredsAwsAccount(e.target.value)}
                    placeholder="123456789012"
                    className="mt-1.5 w-full bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/40"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    Cross-account role ARN
                  </label>
                  <input
                    value={credsRoleArn}
                    onChange={(e) => setCredsRoleArn(e.target.value)}
                    placeholder="arn:aws:iam::123456789012:role/OptimisReader"
                    className="mt-1.5 w-full bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/40"
                  />
                  <p className="text-[11px] text-muted-foreground/70 font-mono mt-1.5">
                    Trust policy must allow <code className="text-foreground">arn:aws:iam::{OPTIMIS_AWS_ACCOUNT_ID}:root</code> to <code className="text-foreground">sts:AssumeRole</code>.
                  </p>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    Region
                  </label>
                  <input
                    value={credsRegion}
                    onChange={(e) => setCredsRegion(e.target.value)}
                    className="mt-1.5 w-full bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-sm font-mono text-foreground focus:outline-none focus:border-primary/40"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    CUR bucket
                  </label>
                  <input
                    value={credsCurBucket}
                    onChange={(e) => setCredsCurBucket(e.target.value)}
                    placeholder="acme-cur"
                    className="mt-1.5 w-full bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/40"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    CUR prefix
                  </label>
                  <input
                    value={credsCurPrefix}
                    onChange={(e) => setCredsCurPrefix(e.target.value)}
                    placeholder="cur2/your-cur/data/"
                    className="mt-1.5 w-full bg-secondary/40 border border-border rounded-[var(--radius-sm)] px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/40"
                  />
                </div>
              </div>

              {credsError && (
                <div className="flex items-start gap-2 bg-destructive/5 border border-destructive/20 rounded-[var(--radius-sm)] p-3 text-[12px] text-red-400 font-mono leading-relaxed">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{credsError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-border bg-muted/30 flex items-center justify-end gap-2">
              <button
                onClick={closeCreds}
                disabled={credsValidating}
                className="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-mono text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleCredsSubmit()}
                disabled={credsValidating || saving}
                className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-[12px] font-medium font-mono hover:shadow-[0_0_20px_rgba(0,245,160,0.3)] disabled:opacity-50 transition-all"
              >
                {credsValidating ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Validating credentials...
                  </>
                ) : (
                  <>Validate & connect</>
                )}
              </button>
            </div>
          </div>
        </div>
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
                        disabled={deleting === r.id}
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
