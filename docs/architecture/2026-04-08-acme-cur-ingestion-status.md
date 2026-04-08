# Acme CUR Ingestion Status

This note captures the current reality of the Optimis demo pipeline after inspecting the local `acme-demo` AWS app, the downloaded AWS CUR files, and the current Optimis backend/frontend.

## Current Reality

Optimis has a real dashboard/API shell and a seeded demo data model, but it does not yet have a real end-to-end AWS billing ingestion path.

Today:
- the dashboard reads `cost_records` already stored in the backend
- the backend exposes a thin `/ingest` endpoint that accepts normalized cost rows
- there is no CUR parser or automated `AWS CUR -> service_id -> cost_records` pipeline in the repo
- commit/service mapping exists conceptually through `repo_paths`, but real AWS cost attribution is not yet wired to that same service layer

## What Was Verified

### 1. The downloaded CUR files are real AWS billing artifacts

The files in `~/Downloads/` are legitimate CUR outputs for the April 2026 billing window.

Observed from the sampled report:
- positive usage exists
- credits almost exactly offset that usage, producing near-zero net cost
- the sampled CUR does not contain usable `resourceTags/user:service` values

This means the report is not empty, but it is not yet service-attributable in a way Optimis can consume directly.

### 2. `acme-demo` already defines the intended service boundaries

The `acme-demo` repo is the AWS demo app and is the correct place to define AWS-side ownership.

Documented service boundaries:
- `lambdas/products/` -> `product-catalog`
- `lambdas/orders/` -> `order-service`
- `lambdas/inventory/` -> `inventory-service`

The repo documentation also already defines the intended CUR tag vocabulary:
- `costcast:service = product-catalog`
- `costcast:service = order-service`
- `costcast:service = inventory-service`

### 3. `acme-demo` does not currently apply those AWS tags in CDK

The stack in `acme-demo/stacks/acme_store.py` sets `SERVICE_NAME` environment variables on Lambdas, but that is not an AWS billing tag.

No actual CDK resource tagging calls were found for the intended `costcast:service` tags.

## Correct Mental Model

There are two separate pipelines that must meet at the same internal service registry.

### Billing pipeline

`AWS resources -> CUR rows -> tag/resource mapping -> normalized cost_records`

Purpose:
- provide real billing truth
- aggregate daily service cost
- break spend down by AWS resource type

### Code-change pipeline

`GitHub/CI diff -> repo path mapping -> service_changes/commits`

Purpose:
- determine which service a commit or PR touched
- estimate deltas before merge
- later correlate actual cost changes with those service-touching commits

### The join

Both pipelines must resolve to the same internal `service_id`.

For example:
- AWS side: `costcast:service = product-catalog` -> `service_id = product-catalog`
- Code side: files under `lambdas/products/` -> `service_id = product-catalog`

That shared service identity is the bridge between AWS billing and git history.

## Recommended Immediate Path

### Target state

The real version should be:
1. apply actual AWS resource tags in `acme-demo`
2. activate those tags as AWS cost allocation tags
3. wait for fresh CUR data
4. ingest the tagged CUR into Optimis

### Immediate demo path

Because fresh CUR tagging has AWS billing latency, the near-term demo should:
1. reuse the service contract already implied by `acme-demo`
2. manually transform the downloaded CUR according to that contract
3. map transformed rows into Optimis `cost_records`
4. let the frontend render real backend data from those ingested rows

This keeps the demo aligned with the intended architecture while avoiding a 24-48 hour wait on CUR refresh.

## V1 Contract Shape

The Acme service contract should be treated as:

```json
[
  {
    "service_id": "product-catalog",
    "display_name": "Product Catalog",
    "aws_tags": { "costcast:service": "product-catalog" },
    "repo_paths": ["lambdas/products/"]
  },
  {
    "service_id": "order-service",
    "display_name": "Order Service",
    "aws_tags": { "costcast:service": "order-service" },
    "repo_paths": ["lambdas/orders/"]
  },
  {
    "service_id": "inventory-service",
    "display_name": "Inventory Service",
    "aws_tags": { "costcast:service": "inventory-service" },
    "repo_paths": ["lambdas/inventory/"]
  }
]
```

Notes:
- `service_id` is Optimis's internal identifier
- `aws_tags` is the expected AWS ownership signal for CUR mapping
- `repo_paths` is how commits are mapped to services

## Shared Resource Caveat

Simple service tags only solve direct ownership.

Shared resources like:
- RDS
- API Gateway
- shared bucket/networking/secrets

do not automatically decompose perfectly by service unless they are either:
- separately tagged with more specific ownership, or
- allocated by a follow-up rule

For the near-term Acme demo, it is acceptable to:
- attribute clearly owned costs directly
- bucket ambiguous shared costs into a temporary shared category or a documented manual split

## Sequencing Decision

The next layers to build should be:

1. formalize the Acme service contract
2. manually transform the current CUR according to that contract
3. ingest normalized rows into Optimis
4. render true backend cost data in the dashboard
5. in parallel, add real AWS CDK tags in `acme-demo` for the future non-manual path

Commit attribution polish should come after real service-cost ingestion is anchored.
