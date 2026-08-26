from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..services import stats_service

router = APIRouter(prefix="/api/projects/{project_id}/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(project_id: int, db: Session = Depends(get_db)):
    return stats_service.compute_dashboard_data(db, project_id)


@router.get("/chapters")
def get_chapter_analysis(project_id: int, db: Session = Depends(get_db)):
    return stats_service.compute_chapter_analysis(db, project_id)
