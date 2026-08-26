from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import schemas
from ..database import get_db
from ..services import learning_service

router = APIRouter(prefix="/api/projects/{project_id}/matches", tags=["validation"])


def _serialize(m) -> dict:
    return {
        "id": m.id,
        "project_id": m.project_id,
        "offer_file_id": m.offer_file_id,
        "company_name": m.company_name,
        "dpgf_line_id": m.dpgf_line_id,
        "offer_line_id": m.offer_line_id,
        "score_global": m.score_global,
        "confidence": m.confidence,
        "level_used": m.level_used,
        "statut": m.statut,
        "validation_status": m.validation_status,
        "comment": m.comment,
        "variant_detected": m.variant_detected,
        "variant_details": m.variant_details,
    }


@router.post("/{match_id}/accept")
def accept(project_id: int, match_id: int, body: schemas.ValidationAction, db: Session = Depends(get_db)):
    try:
        m = learning_service.accept_match(db, match_id, body.comment)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _serialize(m)


@router.post("/{match_id}/modify")
def modify(project_id: int, match_id: int, body: schemas.ValidationAction, db: Session = Depends(get_db)):
    try:
        m = learning_service.modify_match(db, match_id, body.dpgf_line_id, body.comment)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _serialize(m)


@router.post("/{match_id}/force")
def force(project_id: int, match_id: int, body: schemas.ValidationAction, db: Session = Depends(get_db)):
    if not body.dpgf_line_id:
        raise HTTPException(400, "dpgf_line_id est requis pour forcer un rapprochement.")
    try:
        m = learning_service.force_match(db, match_id, body.dpgf_line_id, body.comment)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _serialize(m)


@router.post("/{match_id}/cancel")
def cancel(project_id: int, match_id: int, body: schemas.ValidationAction, db: Session = Depends(get_db)):
    try:
        m = learning_service.cancel_match(db, match_id, body.comment)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _serialize(m)
