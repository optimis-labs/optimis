export interface ServiceEstimate {
  service_id: string;
  service_name: string;
  delta_usd: number;
  confidence: string;
  method: string;
}

export interface EstimatePreviewRequest {
  repo: string;
  changed_files: { path: string; change_type: string }[];
  threshold_pct: number;
}

export interface EstimatePreviewResponse {
  total_delta_usd: number;
  gate_status: "pass" | "fail";
  services: ServiceEstimate[];
  estimated_at: string;
}

export interface ApiConfig {
  apiUrl: string;
  apiKey: string;
}

function normalizedBaseUrl(apiUrl: string): string {
  return apiUrl.replace(/\/+$/, "");
}

export async function postEstimatePreview(
  config: ApiConfig,
  body: EstimatePreviewRequest
): Promise<EstimatePreviewResponse> {
  const base = normalizedBaseUrl(config.apiUrl);
  const res = await fetch(`${base}/v1/estimate/preview`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Optimis API ${res.status}: ${text}`);
  }
  return (await res.json()) as EstimatePreviewResponse;
}

export async function checkApiHealth(config: ApiConfig): Promise<void> {
  const base = normalizedBaseUrl(config.apiUrl);
  const res = await fetch(`${base}/health`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Optimis API ${res.status}: ${text}`);
  }
}
