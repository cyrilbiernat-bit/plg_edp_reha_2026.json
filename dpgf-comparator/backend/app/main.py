from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from . import config
from .database import init_db
from .routers import comparison, dashboard, export, matching, projects, upload, validation

app = FastAPI(
    title="Comparateur d'offres DPGF/DQE",
    description="Rapprochement automatique DPGF <-> offres entreprises (CVC, PLB, CFO, CFA, SSI, VRD, TCE)",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.on_event("startup")
def _startup() -> None:
    init_db()


app.include_router(projects.router)
app.include_router(projects.mapping_router)
app.include_router(upload.router)
app.include_router(matching.router)
app.include_router(comparison.router)
app.include_router(dashboard.router)
app.include_router(validation.router)
app.include_router(export.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


if config.FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(config.FRONTEND_DIR), html=True), name="frontend")
