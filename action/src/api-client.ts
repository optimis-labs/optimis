export interface EstimateRequest {
  repo: string;
  pr_number: number;
  base_sha: string;
  head_sha: string;
  changed_files: { path: string; change_type: string }[];
  threshold_pct: number;
}

export interface ServiceEstimate {
  service_id: string;
  service_name: string;
  delta_usd: number;
  confidence: string;
  method: string;
}

export interface EstimateResponse {
  repo: string;
  pr_number: number;
  total_delta_usd: number;
  gate_status: "pass" | "fail";
  services: ServiceEstimate[];
  estimated_at: string;
}

export async function postEstimate(
  apiUrl: string,
  apiKey: string,
  body: EstimateRequest
): Promise<EstimateResponse> {
  const res = await fetch(`${apiUrl}/api/v1/estimate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Optimis API error ${res.status}: ${text}`);
  }

  return res.json() as Promise<EstimateResponse>;
}

// --- record mode (M2) ----------------------------------------------------

export interface DeployedResource {
  type: string;
  id: string;
  region: string;
  account: string;
}

import type { IacChange } from "./terraform-plan";

export interface DeployManifest {
  commit_sha: string;
  repo: string;
  branch: string;
  pr_number: number | null;
  deployed_at: string; // ISO-8601
  author: string;
  author_email: string | null;
  message: string;
  services_touched: string[];
  iac_changes: IacChange[];
  deployed_resources: DeployedResource[];
  tags_applied: boolean;
}

export interface DeployResponse {
  deploy_id: string;
  bucket_a_estimate_usd: number;
  tags_applied: boolean;
}

export async function postDeploy(
  apiUrl: string,
  apiKey: string,
  manifest: DeployManifest
): Promise<DeployResponse> {
  const res = await fetch(`${apiUrl}/v1/ingest/deploy`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(manifest),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Optimis API error ${res.status}: ${text}`);
  }
  return res.json() as Promise<DeployResponse>;
}
