"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, type Service, type ServiceCreate } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { Plus, Trash2, Save, Settings, X } from "lucide-react";

function displayServiceId(id: string) {
  return id.split("::").at(-1) ?? id;
}

function repoServicePrefix(selectedRepo: string | null) {
  if (!selectedRepo) return null;
  return `::${selectedRepo.replace("/", "--")}::`;
}

function ServiceForm({
  onSave,
  onCancel,
}: {
  onSave: (data: ServiceCreate) => Promise<void>;
  onCancel: () => void;
}) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [team, setTeam] = useState("");
  const [repoPaths, setRepoPaths] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      await onSave({
        id,
        name,
        team,
        repo_paths: repoPaths.split("\n").map(s => s.trim()).filter(Boolean),
        aws_tags: [],
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="bg-card rounded-[var(--radius)] border border-primary/20 p-6 mb-6 space-y-5 animate-fade-in-up relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary via-accent-secondary/30 to-transparent" />
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 bg-primary/10 border border-primary/20 rounded-[var(--radius-sm)] flex items-center justify-center">
            <Plus className="h-3 w-3 text-primary" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">New Service</h3>
        </div>
        <button type="button" onClick={onCancel} className="text-muted-foreground hover:text-foreground transition-colors">
          <X className="h-4 w-4" />
        </button>
      </div>
      {err && <p className="text-xs text-red-400 font-mono">✗ {err}</p>}
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">ID (slug)</label>
          <input value={id} onChange={e => setId(e.target.value)} required placeholder="my-service"
            className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/30 placeholder:text-muted-foreground/50 transition-colors" />
        </div>
        <div>
          <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">Name</label>
          <input value={name} onChange={e => setName(e.target.value)} required placeholder="My Service"
            className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/30 placeholder:text-muted-foreground/50 transition-colors" />
        </div>
        <div>
          <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">Team</label>
          <input value={team} onChange={e => setTeam(e.target.value)} required placeholder="Platform"
            className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/30 placeholder:text-muted-foreground/50 transition-colors" />
        </div>
      </div>
      <div>
        <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">Repo Paths (one per line)</label>
        <textarea value={repoPaths} onChange={e => setRepoPaths(e.target.value)} rows={3}
          placeholder="backend/services/my-service/&#10;infra/modules/my-service/"
          className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/30 placeholder:text-muted-foreground/50 transition-colors resize-none" />
      </div>
      <div className="flex gap-3 pt-1">
        <button type="submit" disabled={saving}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] disabled:opacity-50 transition-all">
          <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save Service"}
        </button>
        <button type="button" onClick={onCancel}
          className="px-5 py-2.5 bg-secondary border border-border text-secondary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:bg-muted transition-colors">
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-muted-foreground text-sm font-mono animate-pulse">Loading services…</div>}>
      <SettingsPageContent />
    </Suspense>
  );
}

function SettingsPageContent() {
  const searchParams = useSearchParams();
  const { loading: authLoading, accessToken } = useAuth();
  const selectedRepo = searchParams.get("repo");
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const visibleServices = services.filter((service) => {
    const prefix = repoServicePrefix(selectedRepo);
    return prefix ? service.id.includes(prefix) : true;
  });

  async function load() {
    if (!accessToken) {
      setServices([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setServices(await api.services.list());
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

  async function handleSave(data: ServiceCreate) {
    await api.services.create(data);
    setShowForm(false);
    await load();
  }

  async function handleDelete(id: string) {
    if (!confirm(`Delete service "${id}"? This cannot be undone.`)) return;
    setDeleting(id);
    try {
      await api.services.delete(id);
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
            <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Registry</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">Service Registry</h1>
          <p className="text-sm text-muted-foreground mt-1 font-mono">
            {selectedRepo ? `Heuristic service map for ${selectedRepo}` : "Map services to repos and AWS tags"}
          </p>
        </div>
        <button
          onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] transition-all"
        >
          <Plus className="h-4 w-4" /> Add Service
        </button>
      </div>

      {showForm && <ServiceForm onSave={handleSave} onCancel={() => setShowForm(false)} />}

      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">
          ✗ {error}
        </div>
      )}

      {authLoading || loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading services…</div>
      ) : (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-2 relative">
          <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />

          <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center gap-2">
            <Settings className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Services</span>
            <span className="ml-auto text-[10px] text-muted-foreground font-mono">{visibleServices.length} registered</span>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Service</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Team</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Repo Paths</th>
                <th className="px-6 py-3 text-right text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Baseline</th>
                <th className="px-6 py-3 w-12"></th>
              </tr>
            </thead>
            <tbody>
              {visibleServices.map((s, i) => (
                <tr key={s.id} className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(i + 1, 8)}`}>
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-foreground">{s.name}</p>
                    <p className="text-[11px] text-primary/50 font-mono mt-0.5">{displayServiceId(s.id)}</p>
                  </td>
                  <td className="px-6 py-4 text-sm text-secondary-foreground font-mono">{s.team}</td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1.5">
                      {(s.repo_paths as string[]).map(p => (
                        <span key={p} className="px-2 py-0.5 bg-secondary text-muted-foreground rounded-[var(--radius-sm)] text-[11px] font-mono border border-border">{p}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right text-sm font-mono text-foreground">
                    {s.cost_baseline != null ? (
                      <span className="text-primary/80">${s.cost_baseline.toLocaleString()}</span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleDelete(s.id)}
                      disabled={deleting === s.id}
                      className="text-muted-foreground hover:text-red-400 transition-colors disabled:opacity-50 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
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
