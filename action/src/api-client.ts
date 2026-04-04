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
    throw new Error(`CostCast API error ${res.status}: ${text}`);
  }

  return res.json() as Promise<EstimateResponse>;
}
