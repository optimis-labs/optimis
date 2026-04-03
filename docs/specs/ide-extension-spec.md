# IDE Extension Spec

**Status:** Parked. Not cut from the product, but deferred until Phase 3.

Pre-deployment cost visibility in the editor. Before an engineer pushes code, they see estimated cost impact based on the same data that powers CI/CD estimates.

## Why It's Parked

1. Requires the estimation API to exist first (built in Phase 2 for CI/CD)
2. CI/CD integration delivers similar value at a slightly later point in the workflow
3. IDE extensions are high-maintenance (VSCode, JetBrains, Neovim all need separate implementations)
4. Validates the same hypothesis as CI/CD (will engineers act on cost signals?) — redundant for MVP validation

## Why It's Not Cut

1. Highest-frequency touchpoint — every file save vs. every PR
2. Customer interviews surfaced explicit desire for "shift-left" cost visibility
3. Architecturally, if the estimation API exists, an IDE extension is just a different client calling the same endpoint
4. Competitive differentiator — no existing tool does real-data-backed cost estimates in the IDE

## When to Revisit

After Phase 2 is live and we have data on:
- Do engineers actually change behavior based on PR cost comments?
- Do they want the signal earlier (IDE) or is PR-time sufficient?
- Is the estimation API fast enough for IDE-level latency (<2 seconds)?

## Sketch

If built, the IDE extension would:
- Run on file save (debounced)
- Diff current file against last committed version
- Send diff to the same CostCast estimation API used by CI/CD
- Display inline annotation: "auth-service: +$142/month at current traffic"
- Highlight lines that contribute to cost changes
- Link to dashboard for full service cost context

**Target platform:** VSCode first (largest market share among target users).
