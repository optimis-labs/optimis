from datetime import date, datetime
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from supabase import Client

from app.config import settings
from app.database import get_db
from app.schemas.attribution import DeployManifest
from app.services import attribution as attribution_svc
from app.services import cur_ingest

router = APIRouter(tags=["ingest"])
bearer = HTTPBearer(auto_error=False)


def _verify_api_key(creds: HTTPAuthorizationCredentials | None = Security(bearer)):
    if creds is None or creds.credentials != settings.api_key:
        raise HTTPException(401, "Invalid or missing API key")
    return creds.credentials


# --- Existing: cost records ------------------------------------------------

class CostRecordIn(BaseModel):
    service_id: str
    date: date
    amount_usd: float
    resource_type: str
    usage_qty: float | None = None
    unit_cost: float | None = None


class IngestRequest(BaseModel):
    records: list[CostRecordIn]


class IngestResponse(BaseModel):
    upserted: int


@router.post("/ingest", response_model=IngestResponse)
def ingest_costs(
    body: IngestRequest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    records = [
        {**r.model_dump(), "date": str(r.date)}
        for r in body.records
    ]
    res = db.table("cost_records").upsert(
        records, on_conflict="service_id,date,resource_type"
    ).execute()
    return IngestResponse(upserted=len(res.data))


# --- New: deploy manifest (M2) --------------------------------------------

class DeployIngestResponse(BaseModel):
    deploy_id: str
    bucket_a_estimate_usd: float
    tags_applied: bool


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.isoformat().replace("+00:00", "Z")


def _lookup_org_id_for_repo(db: Client, repo: str) -> str | None:
    """Best-effort: match a connected_repos row to get org_id. Returns None if no match."""
    res = (
        db.table("connected_repos")
        .select("org_id")
        .eq("github_full_name", repo)
        .limit(1)
        .execute()
    )
    if res.data:
        return res.data[0]["org_id"]
    return None


@router.post("/ingest/deploy", response_model=DeployIngestResponse)
def ingest_deploy(
    body: DeployManifest,
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    """Record a deploy. Called by the GitHub Action in `mode: record`.

    Side effects:
    - Upsert `commits` row (sha PK). Sets `deployed_at` as a first-deploy watermark.
    - Insert a new `deploys` row with fresh UUID.
    - Upsert `service_changes` for each touched service.
    """
    org_id = _lookup_org_id_for_repo(db, body.repo)

    # 1. Upsert commit
    commit_row = {
        "sha": body.commit_sha,
        "author": body.author,
        "author_email": body.author_email,
        "repo": body.repo,
        "branch": body.branch,
        "pr_number": body.pr_number,
        "message": body.message,
        "deployed_at": _iso(body.deployed_at),
    }
    if org_id:
        commit_row["org_id"] = org_id
    # Drop Nones so we don't overwrite richer existing values with nulls.
    commit_row = {k: v for k, v in commit_row.items() if v is not None}
    db.table("commits").upsert(commit_row, on_conflict="sha").execute()

    # Fix up deployed_at to be the min(existing, new) so it stays the first-deploy watermark.
    existing = db.table("commits").select("deployed_at").eq("sha", body.commit_sha).limit(1).execute().data
    if existing and existing[0].get("deployed_at"):
        current = existing[0]["deployed_at"]
        incoming = _iso(body.deployed_at)
        if incoming and current > incoming:
            db.table("commits").update({"deployed_at": incoming}).eq("sha", body.commit_sha).execute()

    # 2. Compute bucket A estimate
    bucket_a = sum(
        (c.estimated_monthly_usd or 0.0) for c in body.iac_changes
    )

    # 3. Insert deploy row
    deploy_id = str(uuid4())
    deploy_row = {
        "id": deploy_id,
        "org_id": org_id,
        "commit_sha": body.commit_sha,
        "repo": body.repo,
        "branch": body.branch,
        "pr_number": body.pr_number,
        "deployed_at": _iso(body.deployed_at),
        "services_touched": body.services_touched,
        "iac_changes": [c.model_dump(by_alias=True) for c in body.iac_changes],
        "deployed_resources": [r.model_dump() for r in body.deployed_resources],
        "bucket_a_estimate_usd": bucket_a,
        "tags_applied": body.tags_applied,
    }
    db.table("deploys").insert(deploy_row).execute()

    # 3b. Upsert resource lineage if the manifest provides it (customer-side
    # git blame in record_deploy.py). Idempotent on (resource_id) PK.
    if body.resource_lineage:
        for ln in body.resource_lineage:
            db.table("resource_lineage").upsert({
                "resource_id": ln.resource_id,
                "repo": body.repo,
                "construct_id": ln.construct_id,
                "file_path": ln.file_path,
                "line": ln.line,
                "introduced_by_commit_sha": ln.introduced_by_commit_sha,
                "introduced_commit_message": ln.introduced_commit_message,
                "last_modified_by_commit_sha": ln.last_modified_by_commit_sha,
                "last_modified_commit_message": ln.last_modified_commit_message,
            }, on_conflict="resource_id").execute()

    # 4. Upsert service_changes for each service touched.
    # Auto-create any service rows that don't exist yet — a deploy is the first
    # signal we have that a service exists, so we shouldn't require pre-registration.
    if body.services_touched:
        existing = (
            db.table("services")
            .select("id")
            .in_("id", body.services_touched)
            .execute()
            .data
        )
        existing_ids = {r["id"] for r in existing}
        missing = [sid for sid in body.services_touched if sid not in existing_ids]
        if missing:
            db.table("services").insert([
                {"id": sid, "name": sid, "team": "unknown", "org_id": org_id}
                for sid in missing
            ]).execute()

        change_type = "infra" if body.iac_changes else "application"
        confidence = "high" if body.iac_changes else "medium"
        per_service = bucket_a / len(body.services_touched) if bucket_a else None
        sc_rows = [
            {
                "commit_sha": body.commit_sha,
                "service_id": sid,
                "files_changed": [],
                "change_type": change_type,
                "estimated_delta_usd": per_service,
                "estimation_method": "iac_plan" if body.iac_changes else "deploy_record",
                "confidence": confidence,
            }
            for sid in body.services_touched
        ]
        db.table("service_changes").upsert(sc_rows, on_conflict="commit_sha,service_id").execute()

    return DeployIngestResponse(
        deploy_id=deploy_id,
        bucket_a_estimate_usd=round(bucket_a, 2),
        tags_applied=body.tags_applied,
    )


# --- New: CUR ingestion cron (M4) -----------------------------------------

class CurIngestAccountResult(BaseModel):
    account_id: str
    source: str
    window_start: str
    window_end: str
    resource_cost_rows: int
    cost_record_rows: int
    attribution_rows: int


class CurIngestResponse(BaseModel):
    accounts_processed: int
    results: list[CurIngestAccountResult]


@router.post("/ingest/cur/run", response_model=CurIngestResponse)
def run_cur_ingest(
    account_id: str | None = Query(
        None,
        description="Optionally restrict to one connected_aws_accounts.id (debug/manual reruns).",
    ),
    db: Client = Depends(get_db),
    _: str = Depends(_verify_api_key),
):
    """Daily CUR ingest entrypoint. Called by the Vercel cron forwarder.

    Per active `connected_aws_accounts` row:
      1. Pull recent CUR rows into `resource_costs` + roll into `cost_records`
      2. Re-attribute the ingested window via the attribution engine
    """
    q = db.table("connected_aws_accounts").select("*").eq("status", "active")
    if account_id:
        q = q.eq("id", account_id)
    accounts = q.execute().data or []

    results: list[CurIngestAccountResult] = []
    for acct in accounts:
        summary = cur_ingest.ingest(acct, db)
        attr_rows = 0
        if summary["resource_cost_rows"] > 0:
            attr_rows = attribution_svc.attribute_window(
                account_id=acct["aws_account_id"],
                window_start=datetime.fromisoformat(
                    summary["window_start"].replace("Z", "+00:00")
                ),
                window_end=datetime.fromisoformat(
                    summary["window_end"].replace("Z", "+00:00")
                ),
                db=db,
                org_id=acct["org_id"],
            )
        results.append(CurIngestAccountResult(
            **summary,
            attribution_rows=attr_rows,
        ))

    return CurIngestResponse(
        accounts_processed=len(accounts),
        results=results,
    )
