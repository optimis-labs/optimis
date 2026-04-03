# ADR-002: Attribution Before Estimation

**Status:** Accepted
**Date:** 2026-03

## Context

CostCast has two value propositions:
1. **Attribution** (forensic) — trace cost changes back to specific commits and services
2. **Pre-deployment estimation** (preventive) — predict cost impact before code ships

Both are part of the product vision. The question is build order.

## Decision

Build the attribution layer first. Estimation is built on top of it.

## Rationale

- **Estimation requires historical data.** You can't predict "this PR will cost $X/month more" without knowing what the service costs today per unit of traffic. That data comes from the attribution layer.
- **Attribution without estimation is still valuable.** It solves the war-room problem: "our bill spiked, who did it?" Teams currently spend hours or days on this.
- **Estimation without attribution is guessing.** Rate-card-based estimates (what Infracost does) don't account for actual usage patterns. Our differentiator is estimates grounded in real billing data.

## Risk

Attribution alone is a rearview mirror — lower engagement frequency than prevention. Must move to estimation quickly to build daily usage habits. Attribution is the engine, not the product.

## Sequence

1. Ship attribution (cost ingestion + commit mapping + dashboard)
2. Ship estimation (CI/CD cost delta on PRs, using attribution data)
3. Ship prevention (CI/CD gate that blocks PRs exceeding threshold)
