import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import {
  parseProviderTokenCookie,
  readStoredProviderToken,
  resolveProviderToken,
} from "@/lib/provider-token";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/v1";

let _token: string | null = null;
let _providerToken: string | null = null;
const _supabase = typeof window === "undefined" ? null : createSupabaseClient();

export function setApiToken(token: string | null) {
  _token = token;
}

export function setProviderToken(token: string | null) {
  _providerToken = token;
}

async function req<T>(path: string, init?: RequestInit, _retries = 1): Promise<T> {
  let token = _token;

  let providerToken = _providerToken;
  const cookieProviderToken =
    typeof document === "undefined"
      ? null
      : parseProviderTokenCookie(document.cookie);
  const storedProviderToken =
    typeof window === "undefined"
      ? null
      : readStoredProviderToken(window.localStorage);

  if (_supabase) {
    const {
      data: { session },
    } = await _supabase.auth.getSession();
    token = session?.access_token ?? token;
    if (token !== _token) {
      _token = token;
    }
    providerToken = resolveProviderToken(
      session?.provider_token,
      providerToken ?? cookieProviderToken ?? storedProviderToken,
    );
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (providerToken) {
    headers["X-GitHub-Token"] = providerToken;
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: init?.signal,
    });
  } catch (err) {
    // If the fetch was intentionally aborted (e.g. component unmounted), re-throw
    // as a recognisable AbortError so callers can ignore it.
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    // Transient network failure (TCP reset, server disconnect). Retry once.
    if (_retries > 0) {
      await new Promise((r) => setTimeout(r, 200));
      return req<T>(path, init, _retries - 1);
    }
    throw err;
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${path} -> ${res.status}: ${text}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

// ── Types ──────────────────────────────────────────────────────────────────

export interface Service {
  id: string;
  name: string;
  team: string;
  repo_paths: string[];
  aws_tags: Record<string, string>[];
  cost_baseline: number | null;
  created_at: string;
}

export interface ServiceCostSummary {
  service_id: string;
  service_name: string;
  team: string;
  total_usd: number;
  prev_total_usd: number;
  pct_change: number;
  sparkline: number[];
}

export interface ServiceCostDetail {
  service_id: string;
  service_name: string;
  time_series: { date: string; amount_usd: number }[];
  resource_breakdown: { resource_type: string; total_usd: number }[];
  cost_baseline: number | null;
}

export interface CommitWithChange {
  sha: string;
  author: string;
  repo: string;
  branch: string;
  pr_number: number | null;
  merged_at: string | null;
  message: string;
  service_id: string;
  change_type: string;
  estimated_delta_usd: number | null;
  confidence: string | null;
  files_changed: string[];
}

export interface PREstimate {
  id: number;
  repo: string;
  pr_number: number;
  pr_title?: string | null;
  total_delta_usd: number | null;
  gate_status: string;
  comment_posted: boolean;
  estimated_at: string;
  actual_delta_usd: number | null;
}

export interface ServiceCreate {
  id: string;
  name: string;
  team: string;
  repo_paths: string[];
  aws_tags: Record<string, string>[];
}

export interface ConnectedRepo {
  id: number;
  org_id: string;
  github_full_name: string;
  github_default_branch: string | null;
  connected_at: string;
}

export interface AvailableRepo {
  full_name: string;
  default_branch: string;
  private: boolean;
  description: string | null;
  owner_login: string | null;
  owner_avatar_url: string | null;
  stargazers_count: number;
  updated_at: string | null;
}

export interface UserInfo {
  id: string;
  email: string | null;
  org_id: string;
  org_name: string;
}


export interface RepoSyncResult {
  repo: string;
  commits: number;
  estimates: number;
  services: number;
  cost_records: number;
}

export interface PRImpact {
  pr_number: number;
  repo: string | null;
  title: string | null;
  total_delta_usd: number;
  n_commits: number;
  confidence: string;
  bucket: string;
  earliest_hour: string | null;
  commit_shas: string[];
  authors: string[];
}

// Attribution engine (M6)

export type Confidence = "HIGH" | "MEDIUM" | "LOW" | "N/A";
export type Bucket = "A" | "B" | "C" | "ambiguous";

export interface AttributionRow {
  id: string;
  commit_sha: string | null;
  resource_id: string;
  hour: string;
  cost_delta_usd: number;
  method: string;
  confidence: Confidence;
  bucket: Bucket;
  plausible_candidates: string[];
  author: string | null;
  author_email: string | null;
  message: string | null;
  pr_number: number | null;
  repo: string | null;
  service_tag?: string | null;
  service_code?: string | null;
}

export interface SpendSummaryData {
  range: string;
  org_id: string;
  total_usd: number;
  prev_total_usd: number;
  delta_usd: number;
  pct_change: number;
  organic_usd: number;
  top_commits: AttributionRow[];
  bucket_breakdown: Record<string, number>;
}

export interface CommitAttributionDetail {
  commit_sha: string;
  author: string | null;
  author_email: string | null;
  message: string | null;
  pr_number: number | null;
  repo: string | null;
  deployed_at: string | null;
  total_delta_usd: number;
  methods: string[];
  confidence: Confidence;
  bucket: Bucket;
  plausible_candidates: string[];
  attributions: AttributionRow[];
  timeline: { resource_id: string; hour: string; cost_usd: number }[];
  resource_lifecycle?: Record<string, {
    last_billed_hour?: string;
    billing_active?: boolean;
    gap_hours?: number;
    lineage?: {
      introduced_by_commit_sha?: string | null;
      introduced_commit_message?: string | null;
      last_modified_by_commit_sha?: string | null;
      last_modified_commit_message?: string | null;
      file_path?: string | null;
      line?: number | null;
      construct_id?: string | null;
    };
  }>;
  destroyed_resources?: string[];
}

// ── API client ─────────────────────────────────────────────────────────────

const realApi = {
  auth: {
    me: () => req<UserInfo>("/me"),
  },
  services: {
    list: () => req<Service[]>("/services"),
    get: (id: string) => req<Service>(`/services/${id}`),
    create: (body: ServiceCreate) =>
      req<Service>("/services", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Partial<ServiceCreate>) =>
      req<Service>(`/services/${id}`, { method: "PUT", body: JSON.stringify(body) }),
    delete: (id: string) =>
      req<void>(`/services/${id}`, { method: "DELETE" }),
  },
  costs: {
    overview: (repo: string, range = "30d", signal?: AbortSignal) =>
      req<ServiceCostSummary[]>(`/costs?repo=${encodeURIComponent(repo)}&range=${range}`, signal ? { signal } : undefined),
    detail: (serviceId: string, repo: string, range = "30d") =>
      req<ServiceCostDetail>(`/costs/${serviceId}?repo=${encodeURIComponent(repo)}&range=${range}`),
  },
  commits: {
    list: (params: { repo: string; service_id?: string; from?: string; to?: string }) => {
      const qs = new URLSearchParams(
        Object.fromEntries(Object.entries(params).filter(([, v]) => v != null)) as Record<string, string>
      ).toString();
      return req<CommitWithChange[]>(`/commits${qs ? `?${qs}` : ""}`);
    },
  },
  estimates: {
    list: (repo: string) =>
      req<PREstimate[]>(`/estimates?repo=${encodeURIComponent(repo)}`),
  },
  attributions: {
    list: (params: { from?: string; to?: string; min_confidence?: Confidence; service?: string; limit?: number } = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(
        Object.fromEntries(Object.entries(params).filter(([, v]) => v != null)) as Record<string, string>
      ).toString();
      return req<AttributionRow[]>(`/attributions${qs ? `?${qs}` : ""}`, signal ? { signal } : undefined);
    },
    detail: (commitSha: string, signal?: AbortSignal) =>
      req<CommitAttributionDetail>(`/attributions/${encodeURIComponent(commitSha)}`, signal ? { signal } : undefined),
    spendSummary: (range: string = "30d", signal?: AbortSignal) =>
      req<SpendSummaryData>(`/spend-summary?range=${range}`, signal ? { signal } : undefined),
    prs: (range: string = "30d", repo?: string, signal?: AbortSignal) => {
      const qs = new URLSearchParams({ range, ...(repo ? { repo } : {}) }).toString();
      return req<PRImpact[]>(`/prs?${qs}`, signal ? { signal } : undefined);
    },
  },
  repos: {
    list: (signal?: AbortSignal) => req<ConnectedRepo[]>("/repos", signal ? { signal } : undefined),
    connect: (github_full_name: string, default_branch = "main") =>
      req<ConnectedRepo>("/repos", {
        method: "POST",
        body: JSON.stringify({ github_full_name, default_branch }),
      }),
    sync: (id: number) =>
      req<RepoSyncResult>(`/repos/${id}/sync`, { method: "POST" }),
    disconnect: (id: number) =>
      req<void>(`/repos/${id}`, { method: "DELETE" }),
    listAvailable: () =>
      req<AvailableRepo[]>("/repos/available"),
  },
  aws: {
    status: (signal?: AbortSignal) => req<{ connected: boolean }>("/aws/status", signal ? { signal } : undefined),
  },
};

// Demo mode: short-circuit every fetch with hand-crafted fixtures.
// Toggled via NEXT_PUBLIC_DEMO_MODE=1 in .env.local. The shim is typed to
// match `realApi` exactly; if a new endpoint is added, both must stay in sync.
import { demoApi } from "@/lib/demo/fixtures";

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
export const api: typeof realApi = DEMO_MODE ? (demoApi as typeof realApi) : realApi;
