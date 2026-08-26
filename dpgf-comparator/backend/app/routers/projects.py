from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import schemas
from ..database import get_db
from ..models import ColumnMappingPreset, FileImport, LineItem, MatchResult, Project

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _project_to_dict(p: Project, db: Session) -> dict:
    n_dpgf = db.query(FileImport).filter(FileImport.project_id == p.id, FileImport.kind == "DPGF").count()
    n_offers = db.query(FileImport).filter(FileImport.project_id == p.id, FileImport.kind == "OFFER").count()
    n_matches = db.query(MatchResult).filter(MatchResult.project_id == p.id).count()
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "domain": p.domain,
        "theme": p.theme,
        "status": p.status,
        "column_mapping": p.column_mapping,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        "has_dpgf": n_dpgf > 0,
        "nb_offers": n_offers,
        "has_matching": n_matches > 0,
    }


@router.get("")
def list_projects(db: Session = Depends(get_db)):
    projects = db.query(Project).order_by(Project.updated_at.desc()).all()
    return [_project_to_dict(p, db) for p in projects]


@router.post("")
def create_project(body: schemas.ProjectCreate, db: Session = Depends(get_db)):
    p = Project(name=body.name, description=body.description, domain=body.domain)
    db.add(p)
    db.commit()
    db.refresh(p)
    return _project_to_dict(p, db)


@router.get("/{project_id}")
def get_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(404, "Projet introuvable")
    return _project_to_dict(p, db)


@router.patch("/{project_id}")
def update_project(project_id: int, body: schemas.ProjectUpdate, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(404, "Projet introuvable")
    if body.name is not None:
        p.name = body.name
    if body.description is not None:
        p.description = body.description
    if body.domain is not None:
        p.domain = body.domain
    if body.theme is not None:
        p.theme = body.theme
    if body.column_mapping is not None:
        p.column_mapping = body.column_mapping.model_dump()
    db.commit()
    db.refresh(p)
    return _project_to_dict(p, db)


@router.delete("/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(404, "Projet introuvable")
    db.query(MatchResult).filter(MatchResult.project_id == project_id).delete()
    db.delete(p)
    db.commit()
    from ..services import embeddings

    embeddings.invalidate_index(project_id)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Presets de mapping de colonnes (memorisation reutilisable)
# ---------------------------------------------------------------------------
mapping_router = APIRouter(prefix="/api/mapping-presets", tags=["mapping"])


@mapping_router.get("")
def list_presets(db: Session = Depends(get_db)):
    presets = db.query(ColumnMappingPreset).order_by(ColumnMappingPreset.name).all()
    return [{"id": p.id, "name": p.name, "mapping": p.mapping} for p in presets]


@mapping_router.post("")
def create_preset(body: schemas.MappingPresetCreate, db: Session = Depends(get_db)):
    existing = db.query(ColumnMappingPreset).filter(ColumnMappingPreset.name == body.name).first()
    if existing:
        existing.mapping = body.mapping.model_dump()
    else:
        existing = ColumnMappingPreset(name=body.name, mapping=body.mapping.model_dump())
        db.add(existing)
    db.commit()
    db.refresh(existing)
    return {"id": existing.id, "name": existing.name, "mapping": existing.mapping}


@mapping_router.delete("/{preset_id}")
def delete_preset(preset_id: int, db: Session = Depends(get_db)):
    p = db.query(ColumnMappingPreset).filter(ColumnMappingPreset.id == preset_id).first()
    if p:
        db.delete(p)
        db.commit()
    return {"ok": True}
