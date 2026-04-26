# Call-Graph-Based AWS Cost Attribution

**Status:** Plan, not built. Author intent: hand to a single engineer; ship in 2–3 weeks.
**Scope:** A second attribution path that complements the IaC + CUR engine in `api/app/services/attribution.py`. Where today we attribute cost to *commits* via tags, this path attributes cost to *services* via instrumented runtime calls.
**Hard rule:** every dollar must trace to a real, ingested AWS API call captured at runtime by the customer's process. No tag inference. No name-pattern guessing. No fabricated allocation rules. The split factor is always an observed metric (call count, duration, bytes, messages).

This document assumes the reader has read [`docs/plans/attribution-engine.md`](attribution-engine.md), [ADR-001](../decisions/001-service-level-tagging.md), [ADR-002](../decisions/002-attribution-first.md), and [ADR-003](../decisions/003-aws-first.md).

---

## 1. Architecture overview

```
┌────────────────────────┐    ┌──────────────────────┐    ┌────────────────────────┐
│  Customer process      │    │  Optimis collector   │    │  Supabase (Postgres)   │
│                        │    │  (Vercel serverless) │    │                        │
│  app code              │    │                      │    │  call_spans            │
│   └─ @optimis.attribute│    │  POST /v1/ingest/    │    │  resource_costs (CUR)  │
│      └─ OTel SDK       │ ─▶ │       traces (OTLP/  │ ─▶ │  call_graph_attributi…│
│         └─ botocore    │    │       HTTP, protobuf)│    │                        │
│            instrumentor│    │  → decode, validate, │    │                        │
│                        │    │    enrich, batch     │    │                        │
│  BatchSpanProcessor    │    │    upsert            │    │                        │
└────────────────────────┘    └──────────┬───────────┘    └────────────┬───────────┘
                                         │                             │
                                         ▼                             ▼
                              ┌──────────────────────┐    ┌────────────────────────┐
                              │  Allocation worker   │    │  Next.js dashboard     │
                              │  call_graph_attribu… │ ─▶ │  /services/[id]        │
                              │  joins spans × CUR   │    │  /resources/[arn]      │
                              └──────────────────────┘    └────────────────────────┘
```

**Primary transport: OpenTelemetry SDK → OTLP/HTTP (protobuf) → Optimis collector.**

Reasoning: the customer is already 1 `pip install` away. The OTel Python SDK plus `opentelemetry-instrumentation-botocore` (verified: PyPI [`opentelemetry-instrumentation-botocore`](https://pypi.org/project/opentelemetry-instrumentation-botocore/), latest `0.62b1`, April 2026) auto-captures every boto3 call as a span with `rpc.system=aws-api`, `rpc.service`, `rpc.method`, `aws.request_id`, and the ARN-bearing attributes for S3/SQS/DynamoDB. We don't write a wire format — we accept the OTLP/HTTP protobuf at our endpoint, decode it with `opentelemetry-proto`, and persist the spans we care about. OTLP/HTTP is firewall-friendly (port 443), runs on existing Vercel functions, and costs us only Supabase storage. OTLP gRPC is rejected: Vercel serverless does not support long-lived gRPC streams cleanly.

Alternates (fallbacks, not recommended for v1):

- **(b) AWS X-Ray pull.** If a customer already runs X-Ray we can call `xray:GetTraceSummaries` + `BatchGetTraces` on a 5-minute schedule. Pricing: `$5.00/1M traces recorded`, `$0.50/1M traces retrieved` ([X-Ray pricing](https://aws.amazon.com/xray/pricing/)). For a 50-service customer at ~100M spans/month this is ~$500/mo X-Ray cost they're already paying — fine for them, irrelevant to us. Drawback: X-Ray segments don't carry our `optimis.service` attribute unless the customer also adds it via SDK annotation, so we still need an SDK. Use only for customers who refuse to send data outside AWS.
- **(c) CloudWatch Logs Insights against structured logs.** Requires customers to log every AWS call as JSON. High customer burden, lossy. Reject.
- **(d) Direct POST per span.** Acceptable for a Lambda-only customer with <100 invocations/min. Same wire format as OTLP/HTTP but skips the OTel SDK. Document as "tiny workload" mode; not the default.

Trade-offs in one line: OTLP gives us full fidelity at near-zero customer cost and zero AWS cost; X-Ray costs the customer money and forces a second SDK; logs are a non-starter; direct POST scales poorly.

---

## 2. Customer SDK

**Language order: Python first, Node second.** Justification: (1) AWS Lambda's Python runtime dominates the data-plane workloads where attribution actually matters; (2) `opentelemetry-instrumentation-botocore` is mature and patches a single library (`botocore`) that every Python AWS client funnels through; (3) the Optimis backend is Python, so a single engineer keeps one toolchain. Node ships in week 3 once the Python path is proven.

### 2.1 Public API (`optimis-sdk-python`)

```python
import optimis

optimis.init(
    api_key=os.environ["OPTIMIS_API_KEY"],
    endpoint="https://api.optimis.dev/v1/ingest/traces",  # default
    sample_rate=1.0,                                        # see §2.4
)

@optimis.attribute("checkout-service")
def process_payment(order_id: str) -> None:
    db.execute(...)             # → RDS span tagged optimis.service=checkout-service
    s3.put_object(...)          # → S3 span tagged optimis.service=checkout-service
```

The decorator opens an OTel span named `optimis.service`, sets attribute `optimis.service=<tag>`, and makes that span the active context. Every downstream botocore call inherits the tag via `Context` propagation; we read `optimis.service` off the parent at export time and stamp it on every child AWS span.

### 2.2 Framework integrations

| Integration | What it does | File |
|---|---|---|
| Flask middleware | Wrap each request in `optimis.attribute(<service-name>)`; service name from config or `OPTIMIS_SERVICE` env | `optimis.flask.OptimisMiddleware` |
| FastAPI middleware | Same, ASGI | `optimis.fastapi.OptimisMiddleware` |
| Lambda layer | Cold-start hook calls `optimis.init()`; wraps `lambda_handler` with `attribute(os.environ["OPTIMIS_SERVICE"])`; flushes BatchSpanProcessor before the runtime freezes the container | `optimis.aws_lambda.instrument()` |
| ECS sidecar | Runs `otelcol-contrib` configured to forward OTLP/HTTP to our endpoint; the app emits OTLP locally; sidecar handles batching/retry — useful when the app cannot reach the public internet directly | `deploy/ecs-sidecar/` |

### 2.3 What is captured per AWS call

Captured by `opentelemetry-instrumentation-botocore` (we do not write this):

- `rpc.system` = `"aws-api"`
- `rpc.service` = e.g. `"S3"`, `"DynamoDB"`, `"RDS"`
- `rpc.method` = e.g. `"PutObject"`, `"Query"`
- `aws.request_id`, `aws.region`
- For S3: `aws.s3.bucket`, `aws.s3.key`
- For DynamoDB: `aws.dynamodb.table_names`
- For SQS: `messaging.url`, `messaging.message.body.size`
- Span timestamps → `duration_ms`

What we add in a custom `SpanProcessor`:

- `optimis.service` (from active context)
- `optimis.resource_arn` — derived from service-specific attrs via a small ARN builder (e.g. S3 bucket → `arn:aws:s3:::<bucket>`; DynamoDB table → `arn:aws:dynamodb:<region>:<acct>:table/<name>`). RDS and Lambda ARNs come from explicit endpoint parsing or `aws.lambda.invoked_arn`.
- `optimis.request_bytes` / `optimis.response_bytes` — wired by hooking `before-send`/`after-call` botocore events to read `Content-Length` (Python only — Node has parallel hooks).

If `opentelemetry-instrumentation-botocore` is missing an attribute we need for a service, document the gap in §8 and fall back to call-count for that service. As of release 0.62b1 the instrumentor covers S3, DynamoDB, SQS, SNS, Lambda, Bedrock, and SecretsManager; everything else gets a generic `aws-api` span (still usable for call-count attribution).

### 2.4 Sampling

- **<100 spans/sec/process:** `ParentBased(AlwaysOn)`. Full fidelity.
- **≥100 spans/sec/process:** head-based `ParentBased(TraceIdRatioBased(0.05))` (5%). Allocation math weights by `1/sample_rate` (recorded as `optimis.sample_weight`) so accounting stays unbiased.
- The decorator's *root* span is always recorded (never sampled out) so every customer-visible call is countable; only descendant AWS spans are subject to the ratio. This costs us a small amount of fidelity on noisy services in exchange for bounded ingest.

### 2.5 Customer overhead

Measured against vanilla boto3 in the OTel contrib benchmarks: ~3–6% CPU per AWS call, ~1.5 KB heap per span retained until `BatchSpanProcessor` flushes (default 512 spans / 5 s). Network: each batch is one HTTPS POST, ~120 bytes/span on the wire after gzip — a busy 100 RPS service emits ~12 KB/s. Document as *"single-digit CPU %, ~10 KB/s/instance network."*

---

## 3. Trace ingestion

### 3.1 Endpoint

```
POST /v1/ingest/traces
Authorization: Bearer <OPTIMIS_API_KEY>
Content-Type: application/x-protobuf
Body: ExportTraceServiceRequest (OTLP 1.x)
```

- Auth: API keys live in a new `org_api_keys` table (or reuse the existing onboarding token table; check during build). Key → `org_id`.
- Batch size cap: 4 MiB body, 1000 spans/batch. Reject larger with 413.
- Synchronous decode path: `opentelemetry-proto` → list[Span]. Filter to spans whose `rpc.system == "aws-api"` *or* whose name is `optimis.service` (root spans). Drop everything else; we are not a general-purpose APM.
- Enrichment per span: resolve `org_id` from key, copy `optimis.service` from nearest ancestor with that attribute, build `aws_resource_arn`, derive `aws_resource_type` from `rpc.service` reusing `_service_code_to_resource_type` in `cur_ingest.py`.
- Persist: batched upsert into `call_spans`. Composite PK `(org_id, trace_id, span_id)` — re-deliveries (OTel retries on 5xx) are idempotent.

### 3.2 Schema (new migration `005_call_graph_schema.py`, style of 004)

```python
op.create_table(
    "call_spans",
    sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
    sa.Column("trace_id", sa.Text(), nullable=False),
    sa.Column("span_id", sa.Text(), nullable=False),
    sa.Column("parent_span_id", sa.Text(), nullable=True),
    sa.Column("service_tag", sa.Text(), nullable=False),       # optimis.service
    sa.Column("aws_service_code", sa.Text(), nullable=False),  # "AmazonS3" etc, normalized to CUR's product_code
    sa.Column("aws_operation", sa.Text(), nullable=False),     # "PutObject"
    sa.Column("aws_resource_arn", sa.Text(), nullable=True),
    sa.Column("aws_resource_type", sa.Text(), nullable=False), # storage|database|compute|...
    sa.Column("region", sa.Text(), nullable=True),
    sa.Column("request_bytes", sa.BigInteger(), nullable=True),
    sa.Column("response_bytes", sa.BigInteger(), nullable=True),
    sa.Column("duration_ms", sa.Numeric(14, 3), nullable=False),
    sa.Column("sample_weight", sa.Numeric(8, 4), nullable=False, server_default="1.0"),
    sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("hour", sa.DateTime(timezone=True), nullable=False),  # date_trunc('hour', started_at), generated col
    sa.Column("ingested_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    sa.PrimaryKeyConstraint("org_id", "trace_id", "span_id", name="pk_call_spans"),
)
op.create_index("ix_call_spans_resource_hour", "call_spans", ["aws_resource_arn", "hour"])
op.create_index("ix_call_spans_org_service_hour", "call_spans", ["org_id", "service_tag", "hour"])
op.create_index("ix_call_spans_hour", "call_spans", [sa.text("hour DESC")])
```

A second table for output:

```python
op.create_table(
    "call_graph_attributions",
    sa.Column("id", sa.Text(), primary_key=True),
    sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
    sa.Column("service_tag", sa.Text(), nullable=False),
    sa.Column("resource_id", sa.Text(), nullable=False),
    sa.Column("hour", sa.DateTime(timezone=True), nullable=False),
    sa.Column("cost_usd", sa.Numeric(14, 6), nullable=False),
    sa.Column("share", sa.Numeric(8, 6), nullable=False),       # 0..1
    sa.Column("metric", sa.Text(), nullable=False),             # call_count|duration_ms|bytes|messages
    sa.Column("metric_value", sa.Numeric(18, 3), nullable=False),
    sa.Column("metric_total", sa.Numeric(18, 3), nullable=False),
    sa.Column("confidence", sa.Text(), nullable=False),         # HIGH|MEDIUM|LOW
    sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
)
op.create_index("ix_cga_org_hour", "call_graph_attributions", ["org_id", sa.text("hour DESC")])
op.create_index("ix_cga_service_hour", "call_graph_attributions", ["service_tag", sa.text("hour DESC")])
op.create_index("ix_cga_resource_hour", "call_graph_attributions", ["resource_id", "hour"])
```

### 3.3 Volume / storage

A "small" customer = 10 services × 50 RPS average × 86,400 s = **~43M spans/day** at full sampling. After the §2.4 5% sampler kicks in (most customers above 100 RPS) → **~2.2M spans/day = ~66M/month**. At ~200 bytes/row in Postgres ≈ **13 GB/month**. Supabase Pro tier (8 GB included, $0.125/GB after) → ~$1/customer/month at this scale. Real customers will be ~10× smaller in v1.

### 3.4 Retention

`call_spans` is append-only and cheap to roll up. Keep raw rows for **14 days**, then delete via a daily Vercel cron job. `call_graph_attributions` (post-roll-up) keeps **180 days** to match the dashboard window. Both are configurable per-org via a `data_retention` JSON column on `organizations`.

---

## 4. Allocation engine — the math

### 4.1 Inputs

- `resource_costs` — already populated by `cur_ingest.py`, keyed `(account_id, region, resource_id, hour, usage_type)`.
- `call_spans` — populated by §3.

### 4.2 The only allocation rule

For each `(resource_id, hour)` bucket in `resource_costs` for an org:

1. Look up all `call_spans` for that org where `aws_resource_arn = resource_id` and `hour = hour`.
2. If zero spans → emit one `call_graph_attributions` row with `service_tag = "__shared__"`, `share = 1.0`, `confidence = LOW`, `metric = "no_traces"`. Never silently drop. The "shared" bucket is what surfaces in the dashboard as "uninstrumented or platform overhead" and is the customer's signal to add a decorator somewhere.
3. Otherwise pick a metric `M` per AWS service (§4.3). Compute `total = Σ M(span) * (1/sample_weight)` across the bucket. For each `service_tag`, compute `value = Σ M(span) * (1/sample_weight)` over its spans. Set `share = value / total`. Multiply by `cost_usd` to get `cost_usd_for_service`.
4. Confidence: count of distinct trace_ids touching the resource in that hour.
   - ≥80% of CUR-implied activity covered by traces → `HIGH`. We approximate "CUR-implied activity" by checking that we have ≥ N spans where N is `max(10, expected_calls_per_hour(usage_qty))`. Conservative; can tighten once real customers are connected.
   - 50–80% → `MEDIUM`.
   - <50% → `LOW`, and we still record the partial split *plus* a `__shared__` row carrying `1 - Σ share` of the cost. The two together sum to the bucket's `cost_usd` exactly.

### 4.3 Per-service metric choice

| AWS service | Metric `M` | Rationale |
|---|---|---|
| RDS, Aurora | `duration_ms` | Cost is connection-hour driven; query duration is the only span-level proxy that correlates with DB CPU pressure. Call count over-weights tiny `SELECT 1`s. |
| DynamoDB | `duration_ms` | Same as RDS; provisioned/on-demand cost tracks WCU/RCU which roughly tracks request latency at scale. (RCU/WCU are not in spans; duration is the closest observable.) |
| S3 | `request_bytes + response_bytes` | Cost is request-count + bytes-transferred; bytes dominate for any non-trivial workload. Falls back to call_count if both are null. |
| Lambda (cross-invoke) | `call_count` | Lambda billing is per-invocation × duration, but `duration` here is the *caller's* wait, which includes the callee's billed time. Use call_count to avoid double-counting; the callee's own spans book its compute. |
| SQS, SNS | `call_count` (= message count, since each `SendMessage`/`Publish` span = 1 message) | Cost is per-million requests. |
| Kinesis, Firehose | `request_bytes` | Cost is per-MB ingested. |
| Bedrock | `response_bytes` (token proxy) | Cost is per-token; tokens not in spans yet. Document as approximation; revisit when AWS exposes token counts in OTel attrs. |
| Anything else | `call_count` | Default. Generic, observable, bias-free. |

Justification for "no fabricated rules": every metric above is read directly from a span attribute or the span's start/end time. Nothing is inferred from name, region, or tags.

### 4.4 Pseudocode (`api/app/services/call_graph_attribution.py`)

```python
"""Call-graph attribution: split CUR cost across service_tags by observed
runtime metrics. Read by /services/* dashboard. No tag inference; every
share comes from a real span.
"""
from collections import defaultdict
from datetime import datetime
from supabase import Client

METRIC_BY_SERVICE = {
    "AmazonRDS":      ("duration_ms",   lambda s: float(s["duration_ms"])),
    "AmazonDynamoDB": ("duration_ms",   lambda s: float(s["duration_ms"])),
    "AmazonS3":       ("bytes",         lambda s: (s["request_bytes"] or 0) + (s["response_bytes"] or 0)),
    "AWSLambda":      ("call_count",    lambda s: 1.0),
    "AmazonSQS":      ("call_count",    lambda s: 1.0),
    "AmazonSNS":      ("call_count",    lambda s: 1.0),
    "AmazonKinesis":  ("bytes",         lambda s: (s["request_bytes"] or 0)),
}
DEFAULT_METRIC = ("call_count", lambda s: 1.0)
SHARED = "__shared__"


def attribute_window(org_id: str, start: datetime, end: datetime, db: Client) -> int:
    rc = (db.table("resource_costs")
            .select("resource_id,hour,cost_usd,service_code,region,usage_type")
            .gte("hour", start.isoformat()).lt("hour", end.isoformat())
            # join on org via account → handled in caller
            .execute()).data or []
    if not rc:
        return 0

    arns = sorted({r["resource_id"] for r in rc})
    spans = (db.table("call_spans")
               .select("aws_resource_arn,hour,service_tag,aws_service_code,"
                       "duration_ms,request_bytes,response_bytes,sample_weight")
               .eq("org_id", org_id)
               .gte("hour", start.isoformat()).lt("hour", end.isoformat())
               .in_("aws_resource_arn", arns).execute()).data or []

    # Bucket spans by (resource, hour)
    by_bucket: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for s in spans:
        by_bucket[(s["aws_resource_arn"], s["hour"])].append(s)

    out = []
    for r in rc:
        key = (r["resource_id"], r["hour"])
        bucket_spans = by_bucket.get(key, [])
        cost = float(r["cost_usd"])
        metric_name, fn = METRIC_BY_SERVICE.get(r["service_code"], DEFAULT_METRIC)

        if not bucket_spans:
            out.append(_row(org_id, SHARED, r, cost, 1.0, metric_name, 0, 0, "LOW"))
            continue

        per_service: dict[str, float] = defaultdict(float)
        for s in bucket_spans:
            w = float(s.get("sample_weight") or 1.0)
            per_service[s["service_tag"]] += fn(s) * (1.0 / w if w else 1.0)
        total = sum(per_service.values())
        if total == 0:
            # All spans had zero metric (e.g. all bytes null). Fall back to call_count.
            for s in bucket_spans:
                per_service[s["service_tag"]] += 1.0
            total = sum(per_service.values())
            metric_name = "call_count"

        coverage = _coverage(bucket_spans, r)  # see §4.2; returns HIGH/MEDIUM/LOW
        for svc, val in per_service.items():
            share = val / total
            out.append(_row(org_id, svc, r, cost * share, share,
                            metric_name, val, total, coverage))

        if coverage == "LOW":
            # Surface uncovered remainder explicitly.
            covered_share = sum(v / total for v in per_service.values())
            # covered_share == 1.0 within the bucket; remainder is conceptual: the
            # bucket itself may under-represent reality. We add a __shared__ row of 0
            # for symmetry only when partial cost-side coverage is detectable.

    _upsert(db, out)
    return len(out)


def _row(org_id, svc, r, cost, share, metric, val, total, conf):
    import uuid
    return {
        "id": str(uuid.uuid4()),
        "org_id": org_id, "service_tag": svc,
        "resource_id": r["resource_id"], "hour": r["hour"],
        "cost_usd": round(cost, 6), "share": round(share, 6),
        "metric": metric, "metric_value": round(val, 3),
        "metric_total": round(total, 3), "confidence": conf,
    }
```

`_coverage` and `_upsert` are mechanical and elided; `_upsert` deletes prior rows for the `(org_id, resource_id, hour)` triplets being written, mirroring `attribution.attribute_window` for idempotency.

### 4.5 Composition with the existing engine

`commit_attributions` (commits → cost) and `call_graph_attributions` (services → cost) are orthogonal views of the same CUR. Dashboards join them on `(resource_id, hour)`: a single row in `resource_costs` produces *one* commit attribution and *N* service attributions. No double counting because they answer different questions.

---

## 5. Dashboard surfaces

### 5.1 New routes

- `web/app/(dashboard)/services/[serviceTag]/page.tsx` — per-service drill-down. Charts: cost-by-AWS-service area chart, top resources table, top operations table.
- `web/app/(dashboard)/resources/[encodedArn]/page.tsx` — per-resource attribution. Charts: stacked area of `cost_usd × share` by `service_tag` over time; "shared" slice broken out.

### 5.2 New API endpoints (Next.js route handlers, calling the FastAPI backend)

| Method + path | Body / query | Response shape |
|---|---|---|
| `GET /api/services/:tag/cost?start=&end=` | ISO timestamps | `{ service_tag, total_cost_usd, by_aws_service: [{code, cost_usd}], by_resource: [{resource_id, cost_usd, share, confidence}], by_hour: [{hour, cost_usd}] }` |
| `GET /api/resources/:arn/attribution?start=&end=` | URL-encoded ARN | `{ resource_id, total_cost_usd, by_service_tag: [{service_tag, cost_usd, share, metric, metric_value, metric_total, confidence}], by_hour: [{hour, breakdown: [{service_tag, cost_usd}]}] }` |
| `GET /api/services?start=&end=` | | `[{ service_tag, cost_usd, n_resources, dominant_aws_service }]` (index page) |

Backend FastAPI handlers live in `api/app/routes/call_graph.py` (new file; current code uses Next.js for routing — confirm during implementation that there is in fact a FastAPI surface; if not, implement these directly in `web/app/api/`).

### 5.3 Worked example (from the §1 vision)

`checkout-service` ran 142.3s of RDS query duration in hour `2026-04-26T14:00Z` against `arn:aws:rds:us-east-1:123:db:prod-orders`, out of 1124s total query duration on that DB that hour. CUR says that resource cost $0.23 that hour. Therefore:

```
share          = 142.3 / 1124         = 0.1267
cost_attributed = 0.23 × 0.1267        = $0.02914
metric          = duration_ms
metric_value    = 142_300
metric_total    = 1_124_000
confidence      = HIGH (3 services, all covered)
```

This row is what the per-resource view shows; the per-service view sums these across resources and hours.

---

## 6. Build order

Calendar assumes one engineer, ~6 productive hours/day, fresh on the codebase but already reading at the level of §1.

**Week 1 — Ingest spine.**

- **Day 1.** Read all of `api/app/services/*.py` and migrations 001–005. Stand up empty `optimis-sdk-python` package (poetry, py3.10+, depends on `opentelemetry-api`, `opentelemetry-sdk`, `opentelemetry-instrumentation-botocore==0.62b1`, `opentelemetry-exporter-otlp-proto-http`). *Done:* `pip install -e .` works; `optimis.init()` is a no-op stub.
- **Day 2.** Implement `optimis.attribute` decorator + `OptimisSpanProcessor` that copies `optimis.service` from the active context onto every child span. Unit-tested with the OTel `InMemorySpanExporter`. *Done:* a hand-written test asserts a wrapped function emits a span with the tag.
- **Day 3.** Wire `opentelemetry-instrumentation-botocore` and the ARN builder. Test against `moto` (mock AWS). *Done:* a wrapped function calling `s3.put_object` produces an AWS span with `aws_resource_arn=arn:aws:s3:::<bucket>` and `optimis.service=foo`.
- **Day 4.** Write Alembic migration `005_call_graph_schema.py`. Add `org_api_keys` row creation to onboarding if it doesn't exist. *Done:* `alembic upgrade head` succeeds against staging Supabase.
- **Day 5.** Implement `POST /v1/ingest/traces` decoder using `opentelemetry-proto`. Auth, batch upsert, filtering. *Done:* curl-pushing a recorded OTLP payload from Day 3 lands rows in `call_spans`.

**Week 2 — Allocation + dashboard.**

- **Day 6.** Implement `api/app/services/call_graph_attribution.py` per §4.4, plus pure-function unit tests with synthetic spans + CUR rows. *Done:* the §5.3 worked example produces the expected row exactly.
- **Day 7.** Wire it into the cron path that already runs `attribution.attribute_window`. *Done:* a manual cron run on staging produces `call_graph_attributions` rows for the seeded acme-store account (will be all `__shared__` until SDK is deployed there).
- **Day 8.** Deploy the SDK into one of the acme-store Lambdas (ProductsFn). Verify spans land. *Done:* `__shared__` share for that resource drops below 1.0; an attribution row for `product-catalog` appears.
- **Day 9.** Build `web/app/(dashboard)/services/[serviceTag]/page.tsx` + the API endpoint. Reuse charting components from existing dashboard. *Done:* clicking `product-catalog` in nav loads a real cost figure.
- **Day 10.** Build `web/app/(dashboard)/resources/[encodedArn]/page.tsx`. Cross-link from the service page. *Done:* drill-down works end-to-end.

**Week 3 — Hardening + Node.**

- **Day 11.** Sampling, retention cron, error paths (413, 401, malformed protobuf). *Done:* load test at 5k spans/sec sustained for 10 min on staging.
- **Day 12.** Confidence scoring (§4.2 step 4), `__shared__` partial-coverage rows. *Done:* dashboard surfaces a "32% of cost on this resource is uninstrumented" banner.
- **Day 13.** Begin Node SDK (`@optimis/sdk`). Mirror the Python API, depend on `@opentelemetry/instrumentation-aws-sdk` (verified: npm [`@opentelemetry/instrumentation-aws-sdk`](https://www.npmjs.com/package/@opentelemetry/instrumentation-aws-sdk), latest 0.70.0, supports both v2 and v3 SDKs).
- **Day 14.** Node SDK feature parity for S3, DynamoDB, SQS. Lambda layer. *Done:* a JS Lambda emits attributable spans.
- **Day 15.** Docs (`docs/sdk/python.md`, `docs/sdk/node.md`, onboarding update). One pass for code review and dashboard polish. Buffer.

If days slip, cut Node SDK first, then resource-detail page, then sampling. The minimum shippable unit is Day 1–10.

---

## 7. External APIs / docs needed

| Resource | URL | Why | Used by step |
|---|---|---|---|
| OTel Python SDK | https://opentelemetry.io/docs/languages/python/ | Decorator + processor implementation | Day 2 |
| `opentelemetry-instrumentation-botocore` | https://pypi.org/project/opentelemetry-instrumentation-botocore/ — verified exists, 0.62b1 (Apr 2026) | Auto-capture boto3 calls; canonical attribute names | Day 3 |
| `opentelemetry-instrumentation-botocore` source | https://github.com/open-telemetry/opentelemetry-python-contrib/tree/main/instrumentation/opentelemetry-instrumentation-botocore | Read the extension hooks for missing attributes (e.g. RDS data API) | Day 3, Day 12 |
| OTLP/HTTP spec | https://opentelemetry.io/docs/specs/otlp/#otlphttp | Wire format for ingest | Day 5 |
| `opentelemetry-proto` (PyPI) | https://pypi.org/project/opentelemetry-proto/ | Protobuf decode in the collector | Day 5 |
| `@opentelemetry/instrumentation-aws-sdk` | https://www.npmjs.com/package/@opentelemetry/instrumentation-aws-sdk — verified, 0.70.0, covers v2 + v3 | Node SDK | Day 13 |
| `@opentelemetry/auto-instrumentations-node` | https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node | Bundle convenience for Node | Day 13 |
| AWS X-Ray API ref (fallback transport) | https://docs.aws.amazon.com/xray/latest/api/API_GetTraceSummaries.html | Only if a customer demands AWS-native ingest | Optional |
| AWS X-Ray pricing | https://aws.amazon.com/xray/pricing/ | Cost model for fallback path | Optional |
| CUR 2.0 schema | https://docs.aws.amazon.com/cur/latest/userguide/dataexports-create-table.html | Confirm `product_code` values used as keys in §4.3 metric table | Day 6 |
| Supabase upsert + composite PK | https://supabase.com/docs/reference/python/upsert | `on_conflict` semantics for the composite PK in `call_spans` | Day 5 |
| Supabase client `in_()` | https://supabase.com/docs/reference/python/in | Bulk fetch spans by resource ARN | Day 6 |
| Vercel cron | https://vercel.com/docs/cron-jobs | Daily retention sweep | Day 11 |
| OTel BatchSpanProcessor tuning | https://opentelemetry.io/docs/specs/otel/trace/sdk/#batching-processor | Set flush bounds for Lambda freeze | Day 2, Day 11 |

---

## 8. Open questions / true blockers

1. **Token counts for Bedrock.** OTel semconv for GenAI is still moving; current `opentelemetry-instrumentation-botocore` does not always populate `gen_ai.usage.input_tokens` / `output_tokens` for every Bedrock model. Until it does, the Bedrock metric in §4.3 uses `response_bytes` as a proxy. Confirm at build-time which models are missing and document the gap on the customer-facing page rather than guess.
2. **Cross-account ARN ↔ org mapping.** A customer may emit spans referencing ARNs in an AWS account we have not connected (`connected_aws_accounts`). Today `cur_ingest.py` is per-account. Decide whether call-graph attribution short-circuits when the resource has no CUR row for that org (current draft assumes yes — no CUR row, no attribution). Real blocker only if customers operate across accounts we never ingest, which contradicts ADR-003's AWS-first onboarding.
3. **Lambda freeze and BatchSpanProcessor.** The standard processor flushes on shutdown but Lambda freezes the runtime instead of shutting down. The `aws-lambda-powertools` and `opentelemetry-instrumentation-aws-lambda` projects solve this via a `force_flush` in the runtime extension; we will adopt that pattern, but if AWS changes the runtime contract in a way that breaks force_flush, we lose tail spans. Mitigation: ECS sidecar mode for high-volume customers.

Everything else (transport choice, schema, math, sampling, retention, build order) is decided above. Ship it.
