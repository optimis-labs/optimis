from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes import services, costs, commits, estimates, ingest


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield


app = FastAPI(
    title="CostCast API",
    version="0.1.0",
    description="Cloud cost attribution platform — ties infrastructure costs to code changes.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(services.router, prefix="/api/v1")
app.include_router(costs.router, prefix="/api/v1")
app.include_router(commits.router, prefix="/api/v1")
app.include_router(estimates.router, prefix="/api/v1")
app.include_router(ingest.router, prefix="/api/v1")


@app.get("/health")
def health():
    return {"status": "ok"}
