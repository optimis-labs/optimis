# Open Questions

Unresolved questions from customer discovery, architecture discussions, and PRD analysis. Grouped by category.

## Product & Market

- [ ] **Target market validation.** The PRD targets midsize companies (50-500 engineers), but every customer interview was at a large enterprise (State Farm, IBM, Deloitte, AWS, Dell, Nvidia, Rackspace). The midsize thesis was reasoned into, not validated. Do we need midsize-specific interviews?

- [ ] **Pricing model.** No pricing strategy exists anywhere. What's the unit of pricing — per repo, per service, per seat, per cloud spend managed? What's the WTP range? Customer interviews didn't probe willingness to pay.

- [ ] **The Donovan warning.** An interviewee who built a similar product watched it fail and named three failure modes: (1) dev tools have no money, (2) engineers say they care about cost but don't change behavior, (3) pain timing misaligns with purchasing decisions. None of these are addressed in the PRD. How do we de-risk each one?

- [ ] **Scaling simulator alternative.** The Ben/Evis interview surfaced a potentially stronger framing: a "scaling simulator" showing unit economics at projected user scale, targeting founders/CTOs instead of DevOps. This was never tested. Is it worth a discovery sprint?

- [ ] **Buyer vs. user.** The PRD targets engineers as users, but who signs the check? Engineering managers? VP Eng? FinOps? The sales motion is undefined.

## Technical Architecture

- [ ] **CI/CD deployment model.** GitHub Action vs. standalone agent vs. hybrid. See [CI/CD spec](../specs/cicd-spec.md) for tradeoff analysis. Needs a decision.

- [ ] **Application code analysis depth.** For estimating cost impact of application code changes (not IaC): how deep do we go? Options range from regex pattern matching to AST analysis to runtime profiling. Each level adds accuracy but also complexity and language-specific maintenance.

- [ ] **Monorepo support.** Service registry path patterns should handle monorepos, but needs design validation with a real monorepo structure.

- [ ] **New service cold start.** When a PR creates a brand new service with no billing history, what do we estimate from? AWS rate cards as fallback? Flag as "no baseline" and skip estimation?

- [ ] **Multi-tenancy.** Separate databases per customer vs. shared with row-level isolation? Affects cost structure, data isolation guarantees, and scaling model.

- [ ] **Latency budget.** PR cost comment should appear within 30-60 seconds. Is this achievable if we need to query CUR data and run estimation? May need pre-computed cost baselines.

## Onboarding & Adoption

- [ ] **30-minute onboarding claim.** The PRD says setup completes in <30 minutes. This is untested. What are the actual steps? (Connect AWS → map services → install CI integration → run first check.) Where are users likely to get stuck?

- [ ] **Tag quality in the wild.** The service registry depends on AWS resource tags mapping cleanly to services. In practice, many orgs have inconsistent or missing tags. How do we handle this? Auto-detection? Tag cleanup wizard?

- [ ] **Adoption flywheel.** What drives a user from "installed" to "habitual use"? The PRD has no retention strategy. Attribution alone is a rearview mirror (low-frequency engagement). Estimation on PRs creates daily touchpoints, but only if engineers actually read the comments.

## Validation Needed

- [ ] **Do engineers change behavior based on cost signals?** This is the core product bet. The Donovan interview suggests they don't. The PRD assumes they do. This needs to be validated before scaling.

- [ ] **Estimated vs. actual accuracy.** How close are our pre-deployment estimates to actual billing changes? We need a feedback loop that compares estimated deltas to real cost changes after deployment. This is how we build trust and improve the model.

- [ ] **Three pattern detectors sufficient?** The PRD scopes MVP to N+1 queries, over-polling, and hot loops. Are these the right three? Customer interviews mentioned auto-scaling misconfigurations and retry storms as pain points too.
