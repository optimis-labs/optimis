from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.service import ServiceCreate, ServiceUpdate, ServiceOut

router = APIRouter(tags=["services"])


@router.get("/services", response_model=list[ServiceOut])
def list_services(db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    res = db.table("services").select("*").eq("org_id", org_id).order("name").execute()
    return res.data


@router.post("/services", response_model=ServiceOut, status_code=201)
def create_service(body: ServiceCreate, db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    exists = db.table("services").select("id").eq("id", body.id).eq("org_id", org_id).maybe_single().execute()
    if exists.data:
        raise HTTPException(400, f"Service '{body.id}' already exists")
    res = db.table("services").insert({**body.model_dump(), "org_id": org_id}).execute()
    return res.data[0]


@router.get("/services/{service_id}", response_model=ServiceOut)
def get_service(service_id: str, db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    res = db.table("services").select("*").eq("id", service_id).eq("org_id", org_id).maybe_single().execute()
    if not res.data:
        raise HTTPException(404, "Service not found")
    return res.data


@router.put("/services/{service_id}", response_model=ServiceOut)
def update_service(service_id: str, body: ServiceUpdate, db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    data = body.model_dump(exclude_none=True)
    res = db.table("services").update(data).eq("id", service_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Service not found")
    return res.data[0]


@router.delete("/services/{service_id}", status_code=204)
def delete_service(service_id: str, db: Client = Depends(get_db), org_id: str = Depends(get_current_org)):
    res = db.table("services").delete().eq("id", service_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Service not found")
