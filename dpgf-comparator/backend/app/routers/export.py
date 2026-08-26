from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Project
from ..services import export_service

router = APIRouter(prefix="/api/projects/{project_id}/export", tags=["export"])


@router.get("")
def export_project(project_id: int, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(404, "Projet introuvable")
    try:
        content = export_service.export_project_to_excel(db, project_id)
    except Exception as exc:
        raise HTTPException(400, f"Erreur lors de l'export : {exc}") from exc
    filename = f"comparaison_{project.name.replace(' ', '_')}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
