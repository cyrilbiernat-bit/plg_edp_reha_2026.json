from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import jobs
from ..database import SessionLocal, get_db
from ..models import Project
from ..services.matching_engine import MatchingEngine, MatchProgress

router = APIRouter(prefix="/api/projects/{project_id}/matching", tags=["matching"])


def _run_matching_job(job: jobs.Job) -> dict:
    db = SessionLocal()
    try:
        progress = MatchProgress()
        engine = MatchingEngine(db, job.project_id, progress)

        def _sync_progress():
            job.stage = progress.stage
            job.processed = progress.processed
            job.total = progress.total

        # Execution synchrone mais avec mise a jour reguliere de la progression
        # (le moteur met a jour `progress` en continu ; on la reflete sur le job).
        import threading
        import time

        stop = threading.Event()

        def _poll():
            while not stop.is_set():
                _sync_progress()
                time.sleep(0.3)

        t = threading.Thread(target=_poll, daemon=True)
        t.start()
        try:
            result = engine.run()
            proj = db.query(Project).filter(Project.id == job.project_id).first()
            if proj:
                proj.status = "MATCHED"
                db.commit()
        finally:
            stop.set()
        _sync_progress()
        return result
    finally:
        db.close()


@router.post("/run")
def run_matching(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(404, "Projet introuvable")

    job = jobs.create_job("matching", project_id)
    jobs.run_in_background(job, _run_matching_job)
    p.status = "MATCHING"
    db.commit()
    return {"job_id": job.id}


@router.get("/jobs/{job_id}")
def get_job_status(project_id: int, job_id: str):
    job = jobs.get_job(job_id)
    if not job:
        raise HTTPException(404, "Tache introuvable")
    return {
        "id": job.id,
        "stage": job.stage,
        "processed": job.processed,
        "total": job.total,
        "done": job.done,
        "error": job.error,
        "result": job.result,
    }
