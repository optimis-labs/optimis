from datetime import date
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.commit import Commit
from app.models.service_change import ServiceChange
from app.schemas.commit import CommitWithChange

router = APIRouter(tags=["commits"])


@router.get("/commits", response_model=list[CommitWithChange])
def list_commits(
    service_id: str | None = Query(None),
    from_date: date | None = Query(None, alias="from"),
    to_date: date | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Commit, ServiceChange)
        .join(ServiceChange, ServiceChange.commit_sha == Commit.sha)
    )

    if service_id:
        q = q.filter(ServiceChange.service_id == service_id)
    if from_date:
        q = q.filter(Commit.merged_at >= from_date)
    if to_date:
        q = q.filter(Commit.merged_at <= to_date)

    rows = q.order_by(Commit.merged_at.desc()).limit(200).all()

    result = []
    for commit, change in rows:
        result.append(
            CommitWithChange(
                sha=commit.sha,
                author=commit.author,
                repo=commit.repo,
                branch=commit.branch,
                pr_number=commit.pr_number,
                merged_at=commit.merged_at,
                message=commit.message,
                service_id=change.service_id,
                change_type=change.change_type,
                estimated_delta_usd=float(change.estimated_delta_usd) if change.estimated_delta_usd else None,
                confidence=change.confidence,
                files_changed=change.files_changed or [],
            )
        )

    return result
