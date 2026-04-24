/**
 * Minimal `terraform show -json` plan parser.
 *
 * Extracts resource create/modify/destroy actions into the IacChange[] shape
 * expected by POST /v1/ingest/deploy (api/app/schemas/attribution.py).
 *
 * We deliberately do not estimate per-resource cost here — the API has the
 * pricing data. Set `estimated_monthly_usd` to null; the backend can fill it
 * when pricing lookup is wired up post-Sprint-1.
 */
import * as fs from "fs";

export type IacAction = "create" | "modify" | "destroy";

export interface IacChange {
  action: IacAction;
  resource_type: string;
  name: string;
  attribute?: string;
  from?: string | number | null;
  to?: string | number | null;
  estimated_monthly_usd?: number | null;
}

interface TfResourceChange {
  address: string;
  type: string;
  name: string;
  change: {
    actions: string[]; // ["create"] | ["update"] | ["delete"] | ["no-op"] | ["create","delete"] | ["delete","create"] (replace)
    before: unknown;
    after: unknown;
  };
}

interface TfPlanShape {
  resource_changes?: TfResourceChange[];
}

function classifyActions(actions: string[]): IacAction | null {
  if (actions.includes("create") && actions.includes("delete")) return "modify"; // replace
  if (actions.includes("create") && actions.length === 1) return "create";
  if (actions.includes("update") && actions.length === 1) return "modify";
  if (actions.includes("delete") && actions.length === 1) return "destroy";
  return null; // no-op, read-only, etc.
}

export function parseTerraformPlan(planJsonPath: string): IacChange[] {
  if (!fs.existsSync(planJsonPath)) {
    throw new Error(`Terraform plan JSON not found at ${planJsonPath}`);
  }
  const raw = fs.readFileSync(planJsonPath, "utf8");
  const plan = JSON.parse(raw) as TfPlanShape;
  const changes: IacChange[] = [];
  for (const rc of plan.resource_changes || []) {
    const action = classifyActions(rc.change?.actions || []);
    if (!action) continue;
    changes.push({
      action,
      resource_type: rc.type,
      name: rc.name,
      estimated_monthly_usd: null,
    });
  }
  return changes;
}
