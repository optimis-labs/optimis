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

export async function postEstimatePreview(
  config: ApiConfig,
  body: EstimatePreviewRequest
): Promise<EstimatePreviewResponse> {
  const base = config.apiUrl.replace(/\/+$/, "");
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
