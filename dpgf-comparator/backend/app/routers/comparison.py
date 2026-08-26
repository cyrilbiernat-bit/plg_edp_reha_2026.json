from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import LineItem
from ..services import comparison_service, stats_service

router = APIRouter(prefix="/api/projects/{project_id}", tags=["comparison"])


@router.get("/comparison")
def get_comparison_table(project_id: int, db: Session = Depends(get_db)):
    try:
        return comparison_service.build_comparison_table(db, project_id)
    except Exception as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/dpgf-lines/search")
def search_dpgf_lines(project_id: int, q: str = "", limit: int = 25, db: Session = Depends(get_db)):
    query = db.query(LineItem).filter(
        LineItem.project_id == project_id, LineItem.kind == "DPGF", LineItem.is_chapter_row == False  # noqa: E712
    )
    if q:
        query = query.filter(LineItem.designation.ilike(f"%{q}%"))
    lines = query.order_by(LineItem.row_index).limit(limit).all()
    return [
        {
            "id": l.id,
            "reference": l.reference,
            "chapitre": l.chapitre,
            "sous_chapitre": l.sous_chapitre,
            "designation": l.designation,
            "unite": l.unite,
            "quantite": l.quantite,
            "prix_unitaire": l.prix_unitaire,
        }
        for l in lines
    ]


@router.get("/dpgf-lines/{line_id}/stats")
def dpgf_line_stats(project_id: int, line_id: int, db: Session = Depends(get_db)):
    return stats_service.line_price_stats(db, project_id, line_id)
