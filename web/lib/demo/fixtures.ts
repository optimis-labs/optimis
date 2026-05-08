// Demo-mode fake data. Activated when NEXT_PUBLIC_DEMO_MODE === "1".
// Scenario: Acme Corp / acme/backend, 4 services + shared AWS spend, with
// an N+1-query regression spike on product-catalog ~6 days ago.
//
// Shapes mirror @/lib/api types exactly. Numbers are crafted to read cleanly
// in the dashboard charts.

import type {
  AttributionRow,
  AvailableRepo,
  Bucket,
  CommitAttributionDetail,
  CommitWithChange,
  Confidence,
  ConnectedRepo,
  PREstimate,
  PRImpact,
  RepoSyncResult,
  Service,
  ServiceCostDetail,
  ServiceCostSummary,
  ServiceCreate,
  SpendSummaryData,
  UserInfo,
} from "@/lib/api";

const ORG_ID = "demo-org-acme";
const REPO_FULL_NAME = "acme/backend";
const TODAY = new Date();

function isoDay(offsetDaysFromToday: number): string {
  const d = new Date(TODAY);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDaysFromToday);
  return d.toISOString();
}

function isoHour(offsetHoursFromNow: number): string {
  const d = new Date(TODAY);
  d.setUTCMinutes(0, 0, 0);
  d.setUTCHours(d.getUTCHours() + offsetHoursFromNow);
  return d.toISOString();
}

// Deterministic pseudo-random in [0, 1) seeded by a string.
function seeded(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Service catalog ────────────────────────────────────────────────────────

interface DemoService {
  id: string;
  name: string;
  team: string;
  baseline: number; // $/day baseline
  noise: number; // ± fraction
  trend: number; // $/day per day drift
  spikeDayOffset?: number; // days ago for spike
  spikeMultiplier?: number; // peak multiplier
  spikeWidth?: number; // days the spike is elevated
  resourceMix: { resource_type: string; share: number }[];
}

const SERVICES: DemoService[] = [
  {
    id: "product-catalog",
    name: "product-catalog",
    team: "Catalog",
    baseline: 142.83,
    noise: 0.05,
    trend: 0.08,
    spikeDayOffset: 6,
    // 2-day-wide bump centered on day -6: above-baseline area ≈ 2*baseline*(M-1)
    // ≈ 2*142.83*1.093 ≈ $312, ballpark-matching the N+1 commit's $312.14 delta_usd.
    // Noise pushes the actual area ±5% around this target.
    spikeMultiplier: 2.093,
    spikeWidth: 2,
    resourceMix: [
      { resource_type: "Lambda", share: 0.55 },
      { resource_type: "RDS", share: 0.3 },
      { resource_type: "S3", share: 0.1 },
      { resource_type: "DataTransfer", share: 0.05 },
    ],
  },
  {
    id: "order-service",
    name: "order-service",
    team: "Orders",
    baseline: 96.41,
    noise: 0.05,
    trend: 0.0,
    resourceMix: [
      { resource_type: "EC2", share: 0.6 },
      { resource_type: "RDS", share: 0.3 },
      { resource_type: "S3", share: 0.1 },
    ],
  },
  {
    id: "inventory-service",
    name: "inventory-service",
    team: "Catalog",
    baseline: 71.57,
    noise: 0.06,
    trend: 0.0,
    resourceMix: [
      { resource_type: "EC2", share: 0.5 },
      { resource_type: "RDS", share: 0.4 },
      { resource_type: "S3", share: 0.1 },
    ],
  },
  {
    id: "payment-api",
    name: "payment-api",
    team: "Payments",
    baseline: 118.29,
    noise: 0.06,
    trend: 0.18,
    resourceMix: [
      { resource_type: "EC2", share: 0.45 },
      { resource_type: "RDS", share: 0.35 },
      { resource_type: "Lambda", share: 0.1 },
      { resource_type: "S3", share: 0.1 },
    ],
  },
];

// AWS untagged spend (rendered separately in "Untagged AWS spend" section).
const AWS_UNTAGGED: { code: string; baseline: number; trend: number; noise: number }[] = [
  { code: "AmazonEC2", baseline: 88.42, trend: 0.0, noise: 0.025 },
  { code: "AmazonRDS", baseline: 62.17, trend: 0.04, noise: 0.025 },
  { code: "AmazonS3", baseline: 18.36, trend: 0.0, noise: 0.025 },
  { code: "AWSDataTransfer", baseline: 22.71, trend: 0.0, noise: 0.03 },
];

// ── Sparkline generation ───────────────────────────────────────────────────

const FIXTURE_DAYS = 400; // enough to cover any range up to "all"

function dailyForService(svc: DemoService): number[] {
  const rng = seeded("svc:" + svc.id);
  const arr: number[] = [];
  for (let i = 0; i < FIXTURE_DAYS; i++) {
    const dayOffset = -(FIXTURE_DAYS - 1 - i); // -399..0 (today is 0)
    let v = svc.baseline + svc.trend * (FIXTURE_DAYS - 1 - i) * -0.5;
    // Weekly seasonality (slight midweek bump)
    const dow = (i % 7);
    v *= 1 + (dow >= 1 && dow <= 4 ? 0.04 : -0.02);
    // Noise
    v *= 1 + (rng() - 0.5) * 2 * svc.noise;
    // Spike window
    if (svc.spikeDayOffset != null && svc.spikeMultiplier != null && svc.spikeWidth != null) {
      const center = -svc.spikeDayOffset; // dayOffset value at peak
      const dist = Math.abs(dayOffset - center);
      if (dist < svc.spikeWidth) {
        const falloff = 1 - dist / svc.spikeWidth;
        v *= 1 + (svc.spikeMultiplier - 1) * falloff;
      }
    }
    arr.push(Math.max(0, Number(v.toFixed(2))));
  }
  return arr;
}

function dailyForAws(code: string, baseline: number, trend: number, noise: number): number[] {
  const rng = seeded("aws:" + code);
  const arr: number[] = [];
  for (let i = 0; i < FIXTURE_DAYS; i++) {
    let v = baseline + trend * (FIXTURE_DAYS - 1 - i) * -0.5;
    const dow = (i % 7);
    v *= 1 + (dow >= 1 && dow <= 4 ? 0.03 : -0.02);
    v *= 1 + (rng() - 0.5) * 2 * noise;
    arr.push(Math.max(0, Number(v.toFixed(2))));
  }
  return arr;
}

const SERVICE_DAILY: Record<string, number[]> = Object.fromEntries(
  SERVICES.map((s) => [s.id, dailyForService(s)]),
);
const AWS_DAILY: Record<string, number[]> = Object.fromEntries(
  AWS_UNTAGGED.map((a) => [a.code, dailyForAws(a.code, a.baseline, a.trend, a.noise)]),
);

function rangeDays(range: string): number {
  switch (range) {
    case "7d": return 7;
    case "14d": return 14;
    case "30d": return 30;
    case "90d": return 90;
    case "180d": return 180;
    case "365d": return 365;
    case "all": return FIXTURE_DAYS;
    default: return 30;
  }
}

function sliceDaily(daily: number[], days: number): { current: number[]; previous: number[] } {
  const tail = daily.slice(-days);
  const head = daily.slice(Math.max(0, daily.length - days * 2), daily.length - days);
  return { current: tail, previous: head };
}

function sum(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0);
}

// ── Repo + service catalog ─────────────────────────────────────────────────

const CONNECTED_REPO: ConnectedRepo = {
  id: 1,
  org_id: ORG_ID,
  github_full_name: REPO_FULL_NAME,
  github_default_branch: "main",
  connected_at: isoDay(-90),
};

const SERVICE_CATALOG: Service[] = SERVICES.map((s, i) => ({
  id: s.id,
  name: s.name,
  team: s.team,
  repo_paths: [`backend/services/${s.id}/`],
  aws_tags: [{ service: s.id }, { team: s.team.toLowerCase() }],
  cost_baseline: Number((s.baseline * 30).toFixed(2)),
  created_at: isoDay(-120 + i * 7),
}));

// ── Commits + attributions ─────────────────────────────────────────────────

interface DemoCommit {
  sha: string;
  author: string;
  author_email: string;
  message: string;
  pr_number: number | null;
  pr_title: string;
  service_id: string;
  daysAgo: number;
  delta_usd: number; // signed
  bucket: Bucket;
  confidence: Confidence;
  files_changed: string[];
  resource_count: number;
  is_spike?: boolean;
}

const DEMO_COMMITS: DemoCommit[] = [
  {
    sha: "a1f9c2e8d4b5e6f7a8b9c0d1e2f3a4b5c6d7e8f9",
    author: "Mira Chen",
    author_email: "mira@acme.dev",
    message: "feat(catalog): dedupe inventory lookup in /products list",
    pr_number: 482,
    pr_title: "Dedupe inventory lookups (N+1 fix attempt)",
    service_id: "product-catalog",
    daysAgo: 6,
    delta_usd: 312.14,
    bucket: "A",
    confidence: "HIGH",
    files_changed: [
      "backend/services/product-catalog/handlers/list.py",
      "backend/services/product-catalog/db/inventory_join.py",
    ],
    resource_count: 7,
    is_spike: true,
  },
  {
    sha: "b8d4a3c1f2e0a9b8c7d6e5f4a3b2c1d0e9f8a7b6",
    author: "Jordan Park",
    author_email: "jordan@acme.dev",
    message: "perf(payment-api): add per-tenant connection pool warmer",
    pr_number: 478,
    pr_title: "Pre-warm payment connection pool",
    service_id: "payment-api",
    daysAgo: 11,
    delta_usd: 63.78,
    bucket: "A",
    confidence: "MEDIUM",
    files_changed: [
      "backend/services/payment-api/runtime/pool.go",
      "infra/modules/payment-api/main.tf",
    ],
    resource_count: 3,
  },
  {
    sha: "c7e5b6a2d3c4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
    author: "Priya Iyer",
    author_email: "priya@acme.dev",
    message: "chore(orders): bump RDS instance class for steady QPS",
    pr_number: 471,
    pr_title: "Right-size order-service RDS",
    service_id: "order-service",
    daysAgo: 19,
    delta_usd: 41.27,
    bucket: "A",
    confidence: "HIGH",
    files_changed: ["infra/modules/order-service/rds.tf"],
    resource_count: 2,
  },
  {
    sha: "d6c4a1b3e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
    author: "Sam Holloway",
    author_email: "sam@acme.dev",
    message: "feat(inventory): paginate stock-take export",
    pr_number: 469,
    pr_title: "Paginate stock-take export",
    service_id: "inventory-service",
    daysAgo: 22,
    delta_usd: -17.92,
    bucket: "B",
    confidence: "MEDIUM",
    files_changed: ["backend/services/inventory-service/jobs/stocktake.py"],
    resource_count: 2,
  },
  {
    sha: "e5b3c2a4f8d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0",
    author: "Mira Chen",
    author_email: "mira@acme.dev",
    message: "fix(catalog): drop redundant search_path index",
    pr_number: 465,
    pr_title: "Remove unused index on products.search_path",
    service_id: "product-catalog",
    daysAgo: 27,
    delta_usd: -21.65,
    bucket: "A",
    confidence: "HIGH",
    files_changed: ["backend/services/product-catalog/db/migrations/0114.sql"],
    resource_count: 1,
  },
];

// Distribute a commit's `delta_usd` across `n` resources with realistic
// variation, then snap the last value so the rows sum exactly to `delta_usd`.
// This preserves the invariant that aggregateCommits() on the page reproduces
// the fixture's stated delta.
function distributeDelta(delta: number, n: number, sha: string): number[] {
  const rng = seeded("dist:" + sha);
  const weights: number[] = [];
  for (let i = 0; i < n; i++) {
    weights.push(0.6 + rng() * 0.8); // 0.6..1.4 — heavy-tailed enough to read non-uniform
  }
  const total = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => Number(((delta * w) / total).toFixed(2)));
  // Adjust last row so sum matches exactly to the cent.
  const drift = Number((delta - raw.reduce((a, b) => a + b, 0)).toFixed(2));
  raw[raw.length - 1] = Number((raw[raw.length - 1] + drift).toFixed(2));
  return raw;
}

const RESOURCE_LABELS = [
  "fn-list",
  "fn-detail",
  "rds-primary",
  "s3-thumb-cache",
  "fn-search",
  "fn-cron",
  "rds-replica",
];

function buildAttributions(): AttributionRow[] {
  const out: AttributionRow[] = [];
  let id = 1;
  for (const c of DEMO_COMMITS) {
    const splits = distributeDelta(c.delta_usd, c.resource_count, c.sha);
    const baseHour = -c.daysAgo * 24 + 9; // ~9am UTC of that day
    for (let i = 0; i < c.resource_count; i++) {
      out.push({
        id: `attr-${id++}`,
        commit_sha: c.sha,
        resource_id: `${c.service_id}/${RESOURCE_LABELS[i % RESOURCE_LABELS.length]}`,
        hour: isoHour(baseHour + i),
        cost_delta_usd: splits[i],
        method: c.bucket === "A" ? "infra-step" : "usage-correlate",
        confidence: c.confidence,
        bucket: c.bucket,
        plausible_candidates: [],
        author: c.author,
        author_email: c.author_email,
        message: c.message,
        pr_number: c.pr_number,
        repo: REPO_FULL_NAME,
        service_tag: c.service_id,
        service_code: null,
      });
    }
  }
  // A handful of "ambiguous" co-deployed rows the engine couldn't resolve.
  // Small dollars so they don't dominate the bucket breakdown.
  const ambiguousValues = [4.27, 3.18, 2.41, 1.66];
  for (let i = 0; i < ambiguousValues.length; i++) {
    out.push({
      id: `attr-amb-${i}`,
      commit_sha: null,
      resource_id: `shared-vpc/nat-gw-${i}`,
      hour: isoHour(-i * 6 - 3),
      cost_delta_usd: ambiguousValues[i],
      method: "co-deployed",
      confidence: "LOW",
      bucket: "ambiguous",
      plausible_candidates: ["a1f9c2e8d4b5e6f7", "b8d4a3c1f2e0a9b8"],
      author: null,
      author_email: null,
      message: null,
      pr_number: null,
      repo: REPO_FULL_NAME,
      service_tag: null,
      service_code: null,
    });
  }
  return out;
}

const ALL_ATTRIBUTIONS = buildAttributions();

// ── PR estimates / impacts ─────────────────────────────────────────────────

// Per-commit factor for actual-vs-estimate accuracy. Stays within ±10% of
// the estimate so the "accuracy" callout reads as "engine is calibrated."
const ACTUAL_VS_ESTIMATE: Record<string, number> = {
  a1f9c2e8d4b5e6f7a8b9c0d1e2f3a4b5c6d7e8f9: 1.06, // N+1 actual ran a touch hotter
  b8d4a3c1f2e0a9b8c7d6e5f4a3b2c1d0e9f8a7b6: 0.94, // pool warmer slightly less than expected
  c7e5b6a2d3c4e5f6a7b8c9d0e1f2a3b4c5d6e7f8: 1.02,
  d6c4a1b3e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2: 0.91, // savings exceeded estimate
  e5b3c2a4f8d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0: 1.05,
};

const PR_ESTIMATES: PREstimate[] = DEMO_COMMITS.filter((c) => c.pr_number != null).map((c, i) => {
  const factor = ACTUAL_VS_ESTIMATE[c.sha] ?? 1.0;
  return {
    id: 1000 + i,
    repo: REPO_FULL_NAME,
    pr_number: c.pr_number!,
    pr_title: c.pr_title,
    total_delta_usd: Number(c.delta_usd.toFixed(2)),
    gate_status: c.delta_usd > 200 ? "blocked" : c.delta_usd > 50 ? "warn" : "pass",
    comment_posted: true,
    estimated_at: isoDay(-c.daysAgo),
    actual_delta_usd: Number((c.delta_usd * factor).toFixed(2)),
  };
});

// ── Helpers used by api shim ───────────────────────────────────────────────

function summaryForService(svc: DemoService, range: string): ServiceCostSummary {
  const days = rangeDays(range);
  const { current, previous } = sliceDaily(SERVICE_DAILY[svc.id], days);
  const total = sum(current);
  const prev = sum(previous);
  const pct = prev === 0 ? 0 : ((total - prev) / prev) * 100;
  return {
    service_id: svc.id,
    service_name: svc.name,
    team: svc.team,
    total_usd: Number(total.toFixed(2)),
    prev_total_usd: Number(prev.toFixed(2)),
    pct_change: Number(pct.toFixed(2)),
    sparkline: current,
  };
}

function summaryForAws(code: string, range: string): ServiceCostSummary {
  const days = rangeDays(range);
  const { current, previous } = sliceDaily(AWS_DAILY[code], days);
  const total = sum(current);
  const prev = sum(previous);
  const pct = prev === 0 ? 0 : ((total - prev) / prev) * 100;
  return {
    service_id: code,
    service_name: code,
    team: "—",
    total_usd: Number(total.toFixed(2)),
    prev_total_usd: Number(prev.toFixed(2)),
    pct_change: Number(pct.toFixed(2)),
    sparkline: current,
  };
}

function buildSpendSummary(range: string): SpendSummaryData {
  const days = rangeDays(range);
  const services = SERVICES.map((s) => summaryForService(s, range));
  const aws = AWS_UNTAGGED.map((a) => summaryForAws(a.code, range));
  const total = services.reduce((a, b) => a + b.total_usd, 0)
    + aws.reduce((a, b) => a + b.total_usd, 0);
  const prev = services.reduce((a, b) => a + b.prev_total_usd, 0)
    + aws.reduce((a, b) => a + b.prev_total_usd, 0);
  const pct = prev === 0 ? 0 : ((total - prev) / prev) * 100;

  const cutoff = new Date(TODAY.getTime() - days * 86400000);
  const inRange = ALL_ATTRIBUTIONS.filter((a) => new Date(a.hour) >= cutoff);
  const buckets: Record<string, number> = { A: 0, B: 0, C: 0, ambiguous: 0 };
  for (const a of inRange) {
    buckets[a.bucket] = (buckets[a.bucket] ?? 0) + a.cost_delta_usd;
  }
  // Bucket C is "organic baseline" — derive as residual of total minus A+B+ambiguous.
  const attributedAB = (buckets.A ?? 0) + (buckets.B ?? 0) + (buckets.ambiguous ?? 0);
  buckets.C = Math.max(0, total - attributedAB);

  // Top commits by absolute total delta in range. Aggregate per commit_sha
  // first (matching the page's aggregateCommits()), then pick a representative
  // row per commit with the per-commit total replacing cost_delta_usd so
  // downstream consumers see the commit-level number, not a single resource.
  const rangeAttrs = inRange.filter((a) => a.commit_sha != null);
  const totalsByCommit = new Map<string, number>();
  const repByCommit = new Map<string, AttributionRow>();
  for (const a of rangeAttrs) {
    totalsByCommit.set(a.commit_sha!, (totalsByCommit.get(a.commit_sha!) ?? 0) + a.cost_delta_usd);
    if (!repByCommit.has(a.commit_sha!)) repByCommit.set(a.commit_sha!, a);
  }
  const top_commits: AttributionRow[] = Array.from(totalsByCommit.entries())
    .sort(([, a], [, b]) => Math.abs(b) - Math.abs(a))
    .slice(0, 5)
    .map(([sha, total]) => {
      const rep = repByCommit.get(sha)!;
      return { ...rep, cost_delta_usd: Number(total.toFixed(2)) };
    });

  return {
    range,
    org_id: ORG_ID,
    total_usd: Number(total.toFixed(2)),
    prev_total_usd: Number(prev.toFixed(2)),
    delta_usd: Number((total - prev).toFixed(2)),
    pct_change: Number(pct.toFixed(2)),
    organic_usd: Number((buckets.C ?? 0).toFixed(2)),
    top_commits,
    bucket_breakdown: {
      A: Number((buckets.A ?? 0).toFixed(2)),
      B: Number((buckets.B ?? 0).toFixed(2)),
      C: Number((buckets.C ?? 0).toFixed(2)),
      ambiguous: Number((buckets.ambiguous ?? 0).toFixed(2)),
    },
  };
}

function commitWithChange(c: DemoCommit): CommitWithChange {
  return {
    sha: c.sha,
    author: c.author,
    repo: REPO_FULL_NAME,
    branch: "main",
    pr_number: c.pr_number,
    merged_at: isoDay(-c.daysAgo),
    message: c.message,
    service_id: c.service_id,
    change_type: c.delta_usd > 0 ? "infra-add" : "infra-remove",
    estimated_delta_usd: Number(c.delta_usd.toFixed(2)),
    confidence: c.confidence,
    files_changed: c.files_changed,
  };
}

function buildCommitDetail(sha: string): CommitAttributionDetail | null {
  const c = DEMO_COMMITS.find((x) => x.sha === sha);
  if (!c) return null;
  const rows = ALL_ATTRIBUTIONS.filter((a) => a.commit_sha === sha);
  const total = rows.reduce((s, r) => s + r.cost_delta_usd, 0);
  const resource_lifecycle = Object.fromEntries(
    rows.map((r, i) => {
      // Negative-delta commits "destroy" the resource; mark billing_active=false
      // so the commit-detail page's destroyed-badge UI renders.
      const destroyed = c.delta_usd < 0;
      const construct = r.resource_id.split("/").pop() ?? null;
      return [
        r.resource_id,
        {
          last_billed_hour: destroyed ? isoHour(-c.daysAgo * 24 + 9 + i) : r.hour,
          billing_active: !destroyed,
          gap_hours: destroyed ? Math.max(1, c.daysAgo * 24 - 4) : 0,
          lineage: {
            introduced_by_commit_sha: c.sha,
            introduced_commit_message: c.message,
            last_modified_by_commit_sha: c.sha,
            last_modified_commit_message: c.message,
            file_path: c.files_changed[i % c.files_changed.length] ?? null,
            line: 40 + (i * 7) % 80,
            construct_id: construct,
          },
        },
      ];
    }),
  );
  const destroyed_resources = c.delta_usd < 0 ? rows.map((r) => r.resource_id) : [];
  return {
    commit_sha: c.sha,
    author: c.author,
    author_email: c.author_email,
    message: c.message,
    pr_number: c.pr_number,
    repo: REPO_FULL_NAME,
    deployed_at: isoDay(-c.daysAgo),
    total_delta_usd: Number(total.toFixed(2)),
    methods: Array.from(new Set(rows.map((r) => r.method))),
    confidence: c.confidence,
    bucket: c.bucket,
    plausible_candidates: [],
    attributions: rows,
    timeline: rows.map((r) => ({
      resource_id: r.resource_id,
      hour: r.hour,
      cost_usd: r.cost_delta_usd,
    })),
    resource_lifecycle,
    destroyed_resources,
  };
}

function buildPRImpacts(range: string, repo?: string): PRImpact[] {
  const days = rangeDays(range);
  const cutoff = new Date(TODAY.getTime() - days * 86400000);
  return DEMO_COMMITS
    .filter((c) => c.pr_number != null)
    .filter((c) => new Date(isoDay(-c.daysAgo)) >= cutoff)
    .filter((c) => !repo || repo === REPO_FULL_NAME)
    .map((c) => ({
      pr_number: c.pr_number!,
      repo: REPO_FULL_NAME,
      title: c.pr_title,
      total_delta_usd: Number(c.delta_usd.toFixed(2)),
      n_commits: 1,
      confidence: c.confidence,
      bucket: c.bucket,
      earliest_hour: isoHour(-c.daysAgo * 24 + 9),
      commit_shas: [c.sha],
      authors: [c.author],
    }));
}

function buildServiceDetail(serviceId: string, range: string): ServiceCostDetail | null {
  const svc = SERVICES.find((s) => s.id === serviceId);
  const aws = AWS_UNTAGGED.find((a) => a.code === serviceId);

  if (svc) {
    const days = rangeDays(range);
    const daily = SERVICE_DAILY[svc.id].slice(-days);
    const time_series = daily.map((amount, i) => ({
      date: isoDay(-(days - 1 - i)).slice(0, 10),
      amount_usd: amount,
    }));
    const total = sum(daily);
    return {
      service_id: svc.id,
      service_name: svc.name,
      time_series,
      resource_breakdown: svc.resourceMix.map((r) => ({
        resource_type: r.resource_type,
        total_usd: Number((total * r.share).toFixed(2)),
      })),
      cost_baseline: Number((svc.baseline * 30).toFixed(2)),
    };
  }
  if (aws) {
    const days = rangeDays(range);
    const daily = AWS_DAILY[aws.code].slice(-days);
    const time_series = daily.map((amount, i) => ({
      date: isoDay(-(days - 1 - i)).slice(0, 10),
      amount_usd: amount,
    }));
    return {
      service_id: aws.code,
      service_name: aws.code,
      time_series,
      resource_breakdown: [{ resource_type: aws.code.replace(/^Amazon|^AWS/, ""), total_usd: sum(daily) }],
      cost_baseline: null,
    };
  }
  return null;
}

// In-memory mutable state for repo connect/disconnect/sync.
const connectedRepos: ConnectedRepo[] = [CONNECTED_REPO];
let nextRepoId = 2;

const AVAILABLE_REPOS: AvailableRepo[] = [
  {
    full_name: "acme/data-platform",
    default_branch: "main",
    private: true,
    description: "Streaming ETL — Kinesis → Redshift → dbt models for finance",
    owner_login: "acme",
    owner_avatar_url: null,
    stargazers_count: 0,
    updated_at: isoDay(-3),
  },
  {
    full_name: "acme/web-app",
    default_branch: "main",
    private: false,
    description: "Customer-facing storefront (Next.js + Vercel)",
    owner_login: "acme",
    owner_avatar_url: null,
    stargazers_count: 142,
    updated_at: isoDay(-1),
  },
  {
    full_name: "acme/devtools",
    default_branch: "main",
    private: true,
    description: "Internal CLIs, deploy scripts, infra modules",
    owner_login: "acme",
    owner_avatar_url: null,
    stargazers_count: 0,
    updated_at: isoDay(-5),
  },
];

const DEMO_USER: UserInfo = {
  id: "demo-user",
  email: "demo@acme.dev",
  org_id: ORG_ID,
  org_name: "Acme Corp",
};

// ── api shim ───────────────────────────────────────────────────────────────

async function ok<T>(value: T): Promise<T> {
  // Tiny artificial delay so the loading skeletons render instead of flashing.
  await new Promise((r) => setTimeout(r, 60));
  return value;
}

export const demoApi = {
  auth: {
    me: () => ok<UserInfo>(DEMO_USER),
  },
  services: {
    list: () => ok<Service[]>(SERVICE_CATALOG),
    get: (id: string) =>
      ok<Service>(SERVICE_CATALOG.find((s) => s.id === id) ?? SERVICE_CATALOG[0]),
    create: (body: ServiceCreate) =>
      ok<Service>({
        id: body.id,
        name: body.name,
        team: body.team,
        repo_paths: body.repo_paths,
        aws_tags: body.aws_tags,
        cost_baseline: null,
        created_at: new Date().toISOString(),
      }),
    update: (id: string, body: Partial<ServiceCreate>) => {
      const base = SERVICE_CATALOG.find((s) => s.id === id) ?? SERVICE_CATALOG[0];
      return ok<Service>({ ...base, ...body });
    },
    delete: (_id: string) => ok<void>(undefined as void),
  },
  costs: {
    overview: (_repo: string, range = "30d", _signal?: AbortSignal) => {
      const services = SERVICES.map((s) => summaryForService(s, range));
      const aws = AWS_UNTAGGED.map((a) => summaryForAws(a.code, range));
      return ok<ServiceCostSummary[]>([...services, ...aws]);
    },
    detail: (serviceId: string, _repo: string, range = "30d") => {
      const detail = buildServiceDetail(serviceId, range);
      if (!detail) {
        throw new Error(`demoApi.costs.detail: unknown service ${serviceId}`);
      }
      return ok<ServiceCostDetail>(detail);
    },
  },
  commits: {
    list: (_params: { repo: string; service_id?: string; from?: string; to?: string }) =>
      ok<CommitWithChange[]>(DEMO_COMMITS.map(commitWithChange)),
  },
  estimates: {
    list: (_repo: string) => ok<PREstimate[]>(PR_ESTIMATES),
  },
  attributions: {
    list: (
      params: { from?: string; to?: string; min_confidence?: Confidence; service?: string; limit?: number } = {},
      _signal?: AbortSignal,
    ) => {
      let rows = ALL_ATTRIBUTIONS.slice();
      if (params.from) {
        const from = new Date(params.from).getTime();
        rows = rows.filter((r) => new Date(r.hour).getTime() >= from);
      }
      if (params.to) {
        const to = new Date(params.to).getTime();
        rows = rows.filter((r) => new Date(r.hour).getTime() <= to);
      }
      if (params.service) {
        rows = rows.filter((r) => r.service_tag === params.service);
      }
      if (params.limit && rows.length > params.limit) {
        rows = rows.slice(0, params.limit);
      }
      return ok<AttributionRow[]>(rows);
    },
    detail: (commitSha: string, _signal?: AbortSignal) => {
      const detail = buildCommitDetail(commitSha);
      if (!detail) {
        throw new Error(`demoApi.attributions.detail: unknown commit ${commitSha}`);
      }
      return ok<CommitAttributionDetail>(detail);
    },
    spendSummary: (range: string = "30d", _signal?: AbortSignal) =>
      ok<SpendSummaryData>(buildSpendSummary(range)),
    prs: (range: string = "30d", repo?: string, _signal?: AbortSignal) =>
      ok<PRImpact[]>(buildPRImpacts(range, repo)),
  },
  repos: {
    list: (_signal?: AbortSignal) => ok<ConnectedRepo[]>(connectedRepos.slice()),
    connect: (github_full_name: string, default_branch = "main") => {
      const existing = connectedRepos.find((r) => r.github_full_name === github_full_name);
      if (existing) return ok<ConnectedRepo>(existing);
      const row: ConnectedRepo = {
        id: nextRepoId++,
        org_id: ORG_ID,
        github_full_name,
        github_default_branch: default_branch,
        connected_at: new Date().toISOString(),
      };
      connectedRepos.push(row);
      return ok<ConnectedRepo>(row);
    },
    sync: (_id: number) =>
      ok<RepoSyncResult>({
        repo: REPO_FULL_NAME,
        commits: DEMO_COMMITS.length,
        estimates: PR_ESTIMATES.length,
        services: SERVICE_CATALOG.length,
        // Hourly CUR rows across all services × resources × ~30 days. Plausible
        // for a single-repo Acme-sized backend.
        cost_records: 4187,
      }),
    disconnect: (id: number) => {
      const idx = connectedRepos.findIndex((r) => r.id === id);
      if (idx >= 0) connectedRepos.splice(idx, 1);
      return ok<void>(undefined as void);
    },
    listAvailable: () => {
      const taken = new Set(connectedRepos.map((r) => r.github_full_name));
      return ok<AvailableRepo[]>(AVAILABLE_REPOS.filter((r) => !taken.has(r.full_name)));
    },
  },
  aws: {
    status: (_signal?: AbortSignal) => ok<{ connected: boolean }>({ connected: true }),
  },
};
