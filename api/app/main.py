from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes import services, costs, commits, estimates, ingest, auth_routes, repos, demo, estimate_preview, attributions

app = FastAPI(
    title="Optimis API",
    version="0.1.0",
    description="Cloud cost attribution platform — ties infrastructure costs to code changes.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(services.router, prefix="/v1")
app.include_router(costs.router, prefix="/v1")
app.include_router(commits.router, prefix="/v1")
app.include_router(estimates.router, prefix="/v1")
app.include_router(estimate_preview.router, prefix="/v1")
app.include_router(ingest.router, prefix="/v1")
app.include_router(auth_routes.router, prefix="/v1")
app.include_router(repos.router, prefix="/v1")
app.include_router(demo.router, prefix="/v1")
app.include_router(attributions.router, prefix="/v1")


@app.get("/health")
def health():
    return {"status": "ok"}
