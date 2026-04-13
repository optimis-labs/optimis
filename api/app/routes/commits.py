from datetime import date
from fastapi import APIRouter, Depends, Query
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.commit import CommitWithChange

router = APIRouter(tags=["commits"])


@router.get("/commits", response_model=list[CommitWithChange])
def list_commits(
    repo: str = Query(...),
    service_id: str | None = Query(None),
    from_date: date | None = Query(None, alias="from"),
    to_date: date | None = Query(None, alias="to"),
    db: Client = Depends(get_db),
    org_id: str = Depends(get_current_org),
):
    # Get service IDs for this org, then filter service_changes
    org_services = db.table("services").select("id").eq("org_id", org_id).execute().data
    org_service_ids = [s["id"] for s in org_services]
    if not org_service_ids:
        return []

    q = db.table("service_changes").select(
        "service_id, files_changed, change_type, estimated_delta_usd, confidence, "
        "commits(sha, author, repo, branch, pr_number, merged_at, message)"
    ).in_("service_id", org_service_ids)
    if service_id:
        q = q.eq("service_id", service_id)

    rows = q.execute().data

    # Filter on commit date in Python (PostgREST embedded filtering is limited)
    result = []
    for row in rows:
        commit = row.get("commits")
        if not commit:
            continue
        if commit.get("repo") != repo:
            continue
        if from_date and commit.get("merged_at") and commit["merged_at"][:10] < str(from_date):
            continue
        if to_date and commit.get("merged_at") and commit["merged_at"][:10] > str(to_date):
            continue
        result.append(
            CommitWithChange(
                sha=commit["sha"],
                author=commit["author"],
                repo=commit["repo"],
                branch=commit["branch"],
                pr_number=commit.get("pr_number"),
                merged_at=commit.get("merged_at"),
                message=commit["message"],
                service_id=row["service_id"],
                change_type=row["change_type"],
                estimated_delta_usd=float(row["estimated_delta_usd"]) if row.get("estimated_delta_usd") else None,
                confidence=row.get("confidence"),
                files_changed=row.get("files_changed") or [],
            )
        )

    # Sort by merged_at desc, limit 200
    result.sort(key=lambda x: x.merged_at or "", reverse=True)
    return result[:200]
