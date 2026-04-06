import type { EstimateResponse } from "./api-client";

export function formatComment(result: EstimateResponse): string {
  const { total_delta_usd, gate_status, services } = result;
  const sign = total_delta_usd >= 0 ? "+" : "";
  const gateIcon = gate_status === "pass" ? "✅" : "❌";
  const gateLabel = gate_status === "pass" ? "Gate passed" : "Gate failed — merge blocked";

  const serviceRows = services
    .map(s => {
      const sign = s.delta_usd >= 0 ? "+" : "";
      return `| ${s.service_name} | ${sign}$${s.delta_usd.toFixed(0)}/mo | ${s.confidence} | ${s.method} |`;
    })
    .join("\n");

  return `## ${gateIcon} Optimis — PR Cost Impact

**Estimated cost delta:** ${sign}$${Math.abs(total_delta_usd).toFixed(0)}/month
**Gate status:** ${gateLabel}

${services.length > 0 ? `### By Service

| Service | Δ Cost/mo | Confidence | Method |
|---------|-----------|------------|--------|
${serviceRows}` : "_No services matched changed files._"}

---
_[Optimis](https://github.com/optimis-labs/optimis) · Based on 30-day billing baseline · Estimates are approximations_
`;
}
