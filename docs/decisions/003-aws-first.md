# ADR-003: AWS First

**Status:** Accepted
**Date:** 2026-03

## Context

Should CostCast support multiple cloud providers at launch?

## Decision

AWS only for MVP. GCP and Azure are post-MVP.

## Rationale

- **Market share.** AWS is the largest cloud provider. Most interview subjects use it.
- **Data quality.** AWS Cost and Usage Reports (CUR) are the most granular billing data available from any cloud provider. Line-item resource-level detail with tags.
- **Scope control.** Each cloud provider has different billing APIs, tag structures, and resource taxonomies. Multi-cloud from day one triples the integration surface without validating the core product.

## What This Means

- Cost ingestion pipeline is built for CUR format only
- Service registry tag mapping assumes AWS tag structure
- Architecture should not hard-code AWS assumptions into the data model — the Service and CostRecord entities are cloud-agnostic. Only the ingestion pipeline is AWS-specific.
