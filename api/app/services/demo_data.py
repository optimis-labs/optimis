from __future__ import annotations

import random
from datetime import date, datetime, timedelta, timezone

from supabase import Client

TODAY = date(2026, 4, 4)
START = TODAY - timedelta(days=90)
DEMO_REPO = "acme/backend"

SERVICES = [
    {
        "slug": "auth-service",
        "name": "Auth Service",
        "team": "Identity",
        "repo_paths": ["backend/services/auth/", "infra/modules/auth/"],
        "aws_tags": [{"service": "auth"}, {"team": "identity"}],
        "daily_base": 76.0,
    },
    {
        "slug": "payment-api",
        "name": "Payment API",
        "team": "Payments",
        "repo_paths": ["backend/services/payments/", "infra/modules/payments/"],
        "aws_tags": [{"service": "payments"}],
        "daily_base": 136.0,
    },
    {
        "slug": "media-pipeline",
        "name": "Media Pipeline",
        "team": "Platform",
        "repo_paths": ["backend/services/media/", "infra/jobs/media/"],
        "aws_tags": [{"service": "media"}],
        "daily_base": 66.0,
    },
    {
        "slug": "notification-svc",
        "name": "Notification Service",
        "team": "Platform",
        "repo_paths": ["backend/services/notifications/"],
        "aws_tags": [{"service": "notifications"}],
        "daily_base": 15.0,
    },
]

RESOURCE_WEIGHTS = {
    "auth-service": {"EC2": 0.55, "RDS": 0.35, "Lambda": 0.07, "S3": 0.03},
    "payment-api": {"EC2": 0.45, "RDS": 0.40, "Lambda": 0.10, "S3": 0.05},
    "media-pipeline": {"EC2": 0.20, "S3": 0.45, "Lambda": 0.30, "RDS": 0.05},
    "notification-svc": {"Lambda": 0.60, "SQS": 0.30, "S3": 0.10},
}

COMMITS_DATA = [
    {
        "sha": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
        "author": "sarah.chen@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 142,
        "merged_at": datetime(2026, 3, 14, 18, 30, tzinfo=timezone.utc).isoformat(),
        "message": "perf: optimize user session lookups for token validation",
        "service_slug": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/session.py", "backend/services/auth/middleware.py"],
        "estimated_delta_usd": 920.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1",
        "author": "marcus.kim@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 143,
        "merged_at": datetime(2026, 3, 16, 11, 0, tzinfo=timezone.utc).isoformat(),
        "message": "fix: revert session query — caused N+1, spiked RDS costs 40%",
        "service_slug": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/session.py"],
        "estimated_delta_usd": -850.0,
        "estimation_method": "baseline_pct",
        "confidence": "high",
    },
    {
        "sha": "c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
        "author": "priya.patel@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 130,
        "merged_at": datetime(2026, 2, 1, 14, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add Stripe as secondary payment processor",
        "service_slug": "payment-api",
        "change_type": "application",
        "files_changed": ["backend/services/payments/stripe_client.py", "backend/services/payments/router.py", "infra/modules/payments/variables.tf"],
        "estimated_delta_usd": 480.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "medium",
    },
    {
        "sha": "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3",
        "author": "priya.patel@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 138,
        "merged_at": datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add payment retry queue with exponential backoff",
        "service_slug": "payment-api",
        "change_type": "infra",
        "files_changed": ["infra/modules/payments/sqs.tf", "backend/services/payments/retry.py"],
        "estimated_delta_usd": 620.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4",
        "author": "jake.torres@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 119,
        "merged_at": datetime(2026, 1, 20, 16, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add 4K video transcoding pipeline",
        "service_slug": "media-pipeline",
        "change_type": "infra",
        "files_changed": ["infra/jobs/media/transcoding.tf", "backend/services/media/transcoder.py"],
        "estimated_delta_usd": 1200.0,
        "estimation_method": "baseline_pct (15% of 30d billing)",
        "confidence": "low",
    },
    {
        "sha": "f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5",
        "author": "jake.torres@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 135,
        "merged_at": datetime(2026, 2, 28, 10, 0, tzinfo=timezone.utc).isoformat(),
        "message": "perf: batch S3 uploads to reduce API calls",
        "service_slug": "media-pipeline",
        "change_type": "application",
        "files_changed": ["backend/services/media/uploader.py"],
        "estimated_delta_usd": -340.0,
        "estimation_method": "baseline_pct",
        "confidence": "medium",
    },
    {
        "sha": "a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6",
        "author": "sarah.chen@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 111,
        "merged_at": datetime(2026, 1, 10, 12, 0, tzinfo=timezone.utc).isoformat(),
        "message": "chore: upgrade notification-svc Lambda runtime to Python 3.12",
        "service_slug": "notification-svc",
        "change_type": "config",
        "files_changed": ["infra/modules/notifications/lambda.tf"],
        "estimated_delta_usd": 12.0,
        "estimation_method": "baseline_pct (2% of 30d billing)",
        "confidence": "high",
    },
    {
        "sha": "b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7",
        "author": "marcus.kim@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 145,
        "merged_at": datetime(2026, 3, 22, 14, 0, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add OAuth2 PKCE flow for mobile clients",
        "service_slug": "auth-service",
        "change_type": "application",
        "files_changed": ["backend/services/auth/oauth.py", "backend/services/auth/pkce.py"],
        "estimated_delta_usd": 95.0,
        "estimation_method": "baseline_pct (5% of 30d billing)",
        "confidence": "medium",
    },
    {
        "sha": "c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8",
        "author": "priya.patel@acme.com",
        "repo": DEMO_REPO,
        "branch": "main",
        "pr_number": 148,
        "merged_at": datetime(2026, 3, 28, 9, 30, tzinfo=timezone.utc).isoformat(),
        "message": "feat: add payment analytics dashboard backend",
        "service_slug": "payment-api",
        "change_type": "application",
        "files_changed": ["backend/services/payments/analytics.py", "backend/services/payments/reports.py"],
        "estimated_delta_usd": 310.0,
        "estimation_method": "baseline_pct (5% of 30d billing)",
        "confidence": "high",
    },
]

PR_ESTIMATES = [
    {"repo": DEMO_REPO, "pr_number": 142, "total_delta_usd": 920.0, "gate_status": "fail", "comment_posted": True, "actual_delta_usd": 940.0},
    {"repo": DEMO_REPO, "pr_number": 143, "total_delta_usd": -850.0, "gate_status": "pass", "comment_posted": True, "actual_delta_usd": -820.0},
    {"repo": DEMO_REPO, "pr_number": 130, "total_delta_usd": 480.0, "gate_status": "pass", "comment_posted": True, "actual_delta_usd": 510.0},
    {"repo": DEMO_REPO, "pr_number": 138, "total_delta_usd": 620.0, "gate_status": "fail", "comment_posted": True, "actual_delta_usd": None},
    {"repo": DEMO_REPO, "pr_number": 148, "total_delta_usd": 310.0, "gate_status": "pass", "comment_posted": True, "actual_delta_usd": None},
]


def _rng() -> random.Random:
    return random.Random(42)


def _repo_slug(repo_full_name: str) -> str:
    return repo_full_name.replace("/", "--")


def _demo_service_id(org_id: str, repo_full_name: str, slug: str) -> str:
    return f"demo::{org_id}::{_repo_slug(repo_full_name)}::{slug}"


def _repo_label(repo_full_name: str) -> str:
    repo_name = repo_full_name.split("/")[-1]
    parts = [part for chunk in repo_name.split("-") for part in chunk.split("_") if part]
    if not parts:
        return "Demo"
    return " ".join(part.capitalize() for part in parts)


def _service_name_templates(repo_full_name: str) -> dict[str, str]:
    if repo_full_name == DEMO_REPO:
        return {
            "auth-service": "Auth Service",
            "payment-api": "Payment API",
            "media-pipeline": "Media Pipeline",
            "notification-svc": "Notification Service",
        }

    label = _repo_label(repo_full_name)
    return {
        "auth-service": f"{label} Auth",
        "payment-api": f"{label} API",
        "media-pipeline": f"{label} Worker",
        "notification-svc": f"{label} Web",
    }


def _service_repo_paths(repo_full_name: str) -> dict[str, list[str]]:
    if repo_full_name == "optimis-labs/optimis":
        return {
            "auth-service": ["web/app/auth/", "web/lib/supabase/"],
            "payment-api": ["api/app/routes/", "api/app/schemas/"],
            "media-pipeline": ["api/app/services/", "api/seed/"],
            "notification-svc": ["web/app/(dashboard)/", "web/components/"],
        }

    return {service["slug"]: service["repo_paths"] for service in SERVICES}


def _repo_cost_multiplier(repo_full_name: str) -> float:
    """Derive a deterministic cost multiplier from the repo name so different repos get different cost profiles."""
    h = sum(ord(c) * (i + 1) for i, c in enumerate(repo_full_name))
    return 0.4 + (h % 200) / 100  # range: 0.4x to 2.4x


def _repo_spike_offset(repo_full_name: str) -> int:
    """Shift cost spike dates per-repo so patterns differ."""
    h = sum(ord(c) for c in repo_full_name)
    return h % 30 - 15  # -15 to +14 days offset


def _daily_cost(service_slug: str, day: date, rng: random.Random, repo_full_name: str = DEMO_REPO) -> float:
    svc = next(s for s in SERVICES if s["slug"] == service_slug)
    multiplier = _repo_cost_multiplier(repo_full_name)
    base = svc["daily_base"] * multiplier

    spike_offset = _repo_spike_offset(repo_full_name)

    if service_slug == "auth-service":
        spike_date = date(2026, 3, 15) + timedelta(days=spike_offset)
        delta = (day - spike_date).days
        if -1 <= delta <= 2:
            base *= 1.40
        base *= rng.uniform(0.92, 1.08)
    elif service_slug == "payment-api":
        progress = (day - START).days / 90
        base_low = 136 * multiplier
        base_high = 193 * multiplier
        base = base_low + (base_high - base_low) * progress
        base *= rng.uniform(0.95, 1.05)
    elif service_slug == "media-pipeline":
        # Vary the spike days per repo
        spike_days = ((spike_offset % 5), (spike_offset % 5 + 3) % 7)
        if day.weekday() in spike_days:
            base *= rng.uniform(2.5, 4.5)
        else:
            base *= rng.uniform(0.5, 1.1)
    elif service_slug == "notification-svc":
        base *= rng.uniform(0.97, 1.03)

    return round(base, 4)


def _batch_insert(db: Client, table: str, rows: list[dict], size: int = 200):
    for i in range(0, len(rows), size):
        db.table(table).insert(rows[i:i + size]).execute()


def _upsert_commits(db: Client):
    commits = [
        {key: commit[key] for key in ("sha", "author", "repo", "branch", "pr_number", "merged_at", "message")}
        for commit in COMMITS_DATA
    ]
    db.table("commits").upsert(commits).execute()


def _build_repo_services(org_id: str, repo_full_name: str) -> list[dict]:
    service_names = _service_name_templates(repo_full_name)
    service_repo_paths = _service_repo_paths(repo_full_name)
    return [
        {
            "id": _demo_service_id(org_id, repo_full_name, service["slug"]),
            "org_id": org_id,
            "name": service_names[service["slug"]],
            "team": service["team"],
            "repo_paths": service_repo_paths[service["slug"]],
            "aws_tags": service["aws_tags"],
        }
        for service in SERVICES
    ]


def _build_repo_cost_records(org_id: str, repo_full_name: str) -> list[dict]:
    rng = _rng()
    cost_records: list[dict] = []
    for service in SERVICES:
        service_id = _demo_service_id(org_id, repo_full_name, service["slug"])
        for i in range(90):
            day = START + timedelta(days=i)
            total = _daily_cost(service["slug"], day, rng, repo_full_name)
            for resource_type, weight in RESOURCE_WEIGHTS[service["slug"]].items():
                amount = round(total * weight, 4)
                cost_records.append(
                    {
                        "service_id": service_id,
                        "date": str(day),
                        "amount_usd": amount,
                        "resource_type": resource_type,
                        "usage_qty": round(amount / 0.025, 2),
                        "unit_cost": 0.025,
                    }
                )
    return cost_records


def _pick_service_slug(seed: str) -> str:
    index = sum(ord(char) for char in seed) % len(SERVICES)
    return SERVICES[index]["slug"]


def _build_service_changes(org_id: str, repo_full_name: str, commits: list[dict], estimates: list[dict]) -> list[dict]:
    estimate_by_pr = {estimate["pr_number"]: estimate for estimate in estimates}
    service_changes: list[dict] = []
    for commit in commits:
        service_slug = _pick_service_slug(commit["sha"])
        estimate = estimate_by_pr.get(commit.get("pr_number"))
        delta = estimate.get("total_delta_usd") if estimate else None
        service_changes.append(
            {
                "commit_sha": commit["sha"],
                "service_id": _demo_service_id(org_id, repo_full_name, service_slug),
                "files_changed": [],
                "change_type": "application",
                "estimated_delta_usd": delta,
                "estimation_method": "repo_heuristic",
                "confidence": "low" if delta is None else "medium",
            }
        )
    return service_changes


def build_repo_demo_payload(
    org_id: str,
    repo_full_name: str,
    default_branch: str = "main",
    commits: list[dict] | None = None,
    estimates: list[dict] | None = None,
) -> dict:
    services = _build_repo_services(org_id, repo_full_name)
    cost_records = _build_repo_cost_records(org_id, repo_full_name)
    if commits is None:
        commits = [
            {
                key: (
                    repo_full_name
                    if key == "repo"
                    else default_branch
                    if key == "branch"
                    else org_id
                    if key == "org_id"
                    else commit[key]
                )
                for key in ("sha", "author", "repo", "branch", "pr_number", "merged_at", "message")
            }
            | {"org_id": org_id}
            for commit in COMMITS_DATA
        ]
    if estimates is None:
        multiplier = _repo_cost_multiplier(repo_full_name)
        estimates = [
            {
                **estimate,
                "repo": repo_full_name,
                "org_id": org_id,
                "total_delta_usd": round(estimate["total_delta_usd"] * multiplier, 2) if estimate["total_delta_usd"] is not None else None,
                "actual_delta_usd": round(estimate["actual_delta_usd"] * multiplier, 2) if estimate.get("actual_delta_usd") is not None else None,
            }
            for estimate in PR_ESTIMATES
        ]
    service_changes = _build_service_changes(org_id, repo_full_name, commits, estimates)

    return {
        "repo": repo_full_name,
        "services": services,
        "cost_records": cost_records,
        "commits": commits,
        "service_changes": service_changes,
        "estimates": estimates,
        "connected_repo": {
            "org_id": org_id,
            "github_full_name": repo_full_name,
            "github_default_branch": default_branch,
        },
    }


def ensure_repo_analysis(
    db: Client,
    org_id: str,
    repo_full_name: str,
    default_branch: str = "main",
    commits: list[dict] | None = None,
    estimates: list[dict] | None = None,
) -> dict[str, int]:
    payload = build_repo_demo_payload(org_id, repo_full_name, default_branch, commits=commits, estimates=estimates)
    demo_service_ids = [service["id"] for service in payload["services"]]

    db.table("pr_estimates").delete().eq("org_id", org_id).eq("repo", repo_full_name).execute()

    existing_services = (
        db.table("services")
        .select("id")
        .eq("org_id", org_id)
        .in_("id", demo_service_ids)
        .execute()
        .data
    )
    existing_service_ids = [service["id"] for service in existing_services]
    if existing_service_ids:
        db.table("service_changes").delete().in_("service_id", existing_service_ids).execute()
        db.table("cost_records").delete().in_("service_id", existing_service_ids).execute()
        db.table("services").delete().eq("org_id", org_id).in_("id", existing_service_ids).execute()

    commit_shas = [commit["sha"] for commit in payload["commits"]]
    if commit_shas:
        db.table("service_changes").delete().in_("commit_sha", commit_shas).execute()
        db.table("commits").delete().eq("org_id", org_id).eq("repo", repo_full_name).execute()

    services = payload["services"]
    db.table("services").insert(services).execute()

    cost_records = payload["cost_records"]
    _batch_insert(db, "cost_records", cost_records)

    cutoff = str(TODAY - timedelta(days=30))
    for service in SERVICES:
        service_id = _demo_service_id(org_id, repo_full_name, service["slug"])
        rows = (
            db.table("cost_records")
            .select("amount_usd")
            .eq("service_id", service_id)
            .gte("date", cutoff)
            .execute()
            .data
        )
        baseline = round(sum(float(row["amount_usd"]) for row in rows), 2)
        db.table("services").update({"cost_baseline": baseline}).eq("id", service_id).eq("org_id", org_id).execute()

    if payload["commits"]:
        db.table("commits").upsert(payload["commits"]).execute()

    service_changes = payload["service_changes"]
    if service_changes:
        db.table("service_changes").insert(service_changes).execute()

    estimates = payload["estimates"]
    if estimates:
        # Prior rows for (org_id, repo) were deleted above (line 426), so a
        # straight insert is safe and avoids coupling to the unique-constraint
        # name (see migration 003: uq_pr_estimates_org).
        db.table("pr_estimates").insert(estimates).execute()

    db.table("connected_repos").upsert(payload["connected_repo"], on_conflict="org_id,github_full_name").execute()

    return {
        "services": len(services),
        "cost_records": len(cost_records),
        "commits": len(payload["commits"]),
        "estimates": len(estimates),
        "repos": 1,
    }


def load_demo_data(db: Client, org_id: str, repo_full_name: str = DEMO_REPO, default_branch: str = "main") -> dict[str, int]:
    return ensure_repo_analysis(db, org_id, repo_full_name, default_branch)
