"use client";

import { useEffect, useState } from "react";
import { api, type Service, type ServiceCreate } from "@/lib/api";
import { Plus, Trash2, Save } from "lucide-react";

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
    <form onSubmit={submit} className="bg-white rounded-xl border border-violet-200 p-6 mb-6 space-y-4">
      <h3 className="text-sm font-semibold text-zinc-900">New Service</h3>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1">ID (slug)</label>
          <input value={id} onChange={e => setId(e.target.value)} required placeholder="my-service"
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500" />
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1">Name</label>
          <input value={name} onChange={e => setName(e.target.value)} required placeholder="My Service"
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500" />
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1">Team</label>
          <input value={team} onChange={e => setTeam(e.target.value)} required placeholder="Platform"
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500" />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-zinc-700 mb-1">Repo Paths (one per line)</label>
        <textarea value={repoPaths} onChange={e => setRepoPaths(e.target.value)} rows={3}
          placeholder="backend/services/my-service/&#10;infra/modules/my-service/"
          className="w-full px-3 py-2 rounded-lg border border-zinc-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-violet-500" />
      </div>
      <div className="flex gap-3">
        <button type="submit" disabled={saving}
          className="flex items-center gap-1.5 px-4 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 disabled:opacity-50 transition-colors">
          <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel}
          className="px-4 py-2 bg-white border border-zinc-200 text-zinc-600 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors">
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function load() {
    try {
      setServices(await api.services.list());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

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
    <div className="p-8">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Service Registry</h1>
          <p className="text-sm text-zinc-500 mt-1">Define services and map them to repo paths and AWS tags.</p>
        </div>
        <button
          onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-1.5 px-4 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 transition-colors"
        >
          <Plus className="h-4 w-4" /> Add Service
        </button>
      </div>

      {showForm && (
        <ServiceForm onSave={handleSave} onCancel={() => setShowForm(false)} />
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700 mb-6">{error}</div>
      )}

      {loading ? (
        <div className="text-zinc-500 text-sm animate-pulse">Loading services…</div>
      ) : (
        <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Service</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Team</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-zinc-500 uppercase tracking-wide">Repo Paths</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-zinc-500 uppercase tracking-wide">30d Baseline</th>
                <th className="px-6 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {services.map(s => (
                <tr key={s.id} className="border-b border-zinc-100 hover:bg-zinc-50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-zinc-900">{s.name}</p>
                    <p className="text-xs text-zinc-400 font-mono mt-0.5">{s.id}</p>
                  </td>
                  <td className="px-6 py-4 text-sm text-zinc-600">{s.team}</td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {(s.repo_paths as string[]).map(p => (
                        <span key={p} className="px-2 py-0.5 bg-zinc-100 text-zinc-600 rounded text-xs font-mono">{p}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right text-sm font-mono text-zinc-900">
                    {s.cost_baseline != null ? `$${s.cost_baseline.toLocaleString()}` : "—"}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleDelete(s.id)}
                      disabled={deleting === s.id}
                      className="text-zinc-400 hover:text-red-500 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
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
