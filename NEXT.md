# Next session — pick up here

> **This file is ephemeral.** It's a bookmark for one specific handoff between sessions. Once M4 has been executed and is green, delete this file: `rm NEXT.md`. Claude: if you're the agent running M4, your final step before reporting done is to delete this file so it doesn't rot in the repo.

**Where we left off (2026-04-24):** Sprint 1 M1, M2, M3, M5, M6 shipped. M4 (AWS CUR ingestion) is planned and blocked on you doing three AWS console tasks.

**Real-commit-backed seed is live** in Supabase under `org_acme_demo`. Hero total reconciles to $865.00. Your personal login sees an empty clean-slate dashboard unless you manually join the demo org.

## What to do next session

### If it's the next morning (≥24h after 2026-04-24)

Follow `docs/plans/m4-cur-ingestion.md` → **🚦 START HERE** section at the top.
4 steps, all yours. Total time ~10 minutes. Then hand off to Claude.

1. Activate 5 `optimis:*` tags in AWS Billing console
2. Create `optimis-cur-reader` IAM user with the policy in §2.1 of the M4 plan
3. Paste access keys into `api/.env`
4. New Claude session → say **"execute M4 per docs/plans/m4-cur-ingestion.md"**

### If it's sooner than 24h from when you left off

Tags won't be indexed yet. Nothing to do on AWS side. You can still:

- Push the two queued commits if you haven't already: `git push origin main`
- Log in to the deployed Vercel URL, navigate to `/spend`, confirm clean empty state
- Optionally: SQL-add yourself to `org_acme_demo` to preview the pitch narrative (see §5 of `docs/plans/m4-cur-ingestion.md`)

## Where everything is

| Need | File |
|---|---|
| The executable Sprint 1 plan | `docs/plans/sprint-1-demo.md` |
| M4 playbook (do this next) | `docs/plans/m4-cur-ingestion.md` |
| Overall design / algorithm | `docs/plans/attribution-engine.md` |
| AWS state snapshot | `docs/plans/acme-cur-audit.md` |
| Reset the demo | `cd api && uv run python scripts/seed_acme_demo.py` |
| Delete the demo forever | `cd api && uv run python scripts/wipe_acme_demo.py` |
| Run all tests | `cd api && uv run pytest` (45 passing) |

## Facts you might forget

- The demo narrative uses **real** commit SHAs from `github.com/optimis-labs/acme-demo` — so if you click into a commit detail, the SHA will match the real repo. Only the dollar amounts and deploy timestamps are fabricated.
- Seed is **scoped to `org_acme_demo`**. New users logging into the live Vercel site will NOT see it. They get a clean empty dashboard.
- After M4, real AWS cost data lands within ~24h, but **commit attribution (Buckets A and B) only works forward** — historical AWS resources have no commit SHA tag, so their cost is unattributable forever and appears as Bucket C (organic).
- First real commit attribution requires: tag activated → push commit through Optimis GitHub Action → Action injects SHA into Terraform apply → wait ~24h for CUR. So day +2 from activation at earliest.
