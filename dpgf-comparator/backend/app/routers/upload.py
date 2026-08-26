from __future__ import annotations

import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from .. import config
from ..database import get_db
from ..models import FileImport, LineItem, Project
from ..services import excel_io

router = APIRouter(prefix="/api/projects/{project_id}/files", tags=["files"])

ALLOWED_EXT = {".xlsx", ".xls"}


def _project_or_404(project_id: int, db: Session) -> Project:
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(404, "Projet introuvable")
    return p


@router.post("/upload")
async def upload_file(
    project_id: int,
    kind: str = Form(...),
    company_name: str | None = Form(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    _project_or_404(project_id, db)
    kind = kind.upper()
    if kind not in ("DPGF", "OFFER"):
        raise HTTPException(400, "kind doit etre DPGF ou OFFER")

    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_EXT:
        raise HTTPException(400, f"Format non supporte ({suffix}). Utilisez .xlsx ou .xls")

    if kind == "DPGF":
        existing = db.query(FileImport).filter(FileImport.project_id == project_id, FileImport.kind == "DPGF").first()
        if existing:
            raise HTTPException(400, "Une DPGF de reference est deja chargee pour ce projet. Supprimez-la avant d'en importer une nouvelle.")

    project_dir = config.UPLOAD_DIR / str(project_id)
    project_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{suffix}"
    stored_path = project_dir / stored_name
    with stored_path.open("wb") as f:
        shutil.copyfileobj(file.file, f)

    try:
        sheets = excel_io.list_sheets(stored_path)
    except excel_io.ExcelReadError as exc:
        stored_path.unlink(missing_ok=True)
        raise HTTPException(400, str(exc)) from exc

    fi = FileImport(
        project_id=project_id,
        kind=kind,
        company_name=company_name or (Path(file.filename).stem if kind == "OFFER" else None),
        original_filename=file.filename or stored_name,
        stored_path=str(stored_path),
        status="UPLOADED",
    )
    db.add(fi)
    db.commit()
    db.refresh(fi)

    preview = excel_io.preview_sheet(stored_path, sheet_name=sheets[0], header_row=0)

    return {
        "file_id": fi.id,
        "sheets": sheets,
        "headers": preview["headers"],
        "sample_rows": preview["sample_rows"],
        "column_letters": preview["column_letters"],
        "suggested_mapping": preview["suggested_mapping"],
    }


@router.get("/{file_id}/preview")
def preview_file(project_id: int, file_id: int, sheet_name: str, header_row: int = 0, db: Session = Depends(get_db)):
    fi = db.query(FileImport).filter(FileImport.id == file_id, FileImport.project_id == project_id).first()
    if not fi:
        raise HTTPException(404, "Fichier introuvable")
    try:
        preview = excel_io.preview_sheet(fi.stored_path, sheet_name=sheet_name, header_row=header_row)
    except Exception as exc:
        raise HTTPException(400, str(exc)) from exc
    return preview


@router.post("/{file_id}/import")
def import_file(project_id: int, file_id: int, body: dict, db: Session = Depends(get_db)):
    """Charge les lignes du fichier selon la configuration de colonnes fournie
    et memorise cette configuration (au niveau du fichier et du projet)."""
    fi = db.query(FileImport).filter(FileImport.id == file_id, FileImport.project_id == project_id).first()
    if not fi:
        raise HTTPException(404, "Fichier introuvable")

    sheet_name = body.get("sheet_name")
    header_row = int(body.get("header_row", 0))
    mapping = body.get("mapping") or {}
    company_name = body.get("company_name")

    if not mapping.get("designation"):
        raise HTTPException(400, "La colonne 'designation' doit etre configuree.")

    try:
        records = excel_io.load_lines(fi.stored_path, sheet_name, header_row, mapping)
    except excel_io.ExcelReadError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(400, f"Erreur lors du chargement du fichier : {exc}") from exc

    db.query(LineItem).filter(LineItem.file_id == fi.id).delete()

    lines = [
        LineItem(
            project_id=project_id,
            file_id=fi.id,
            kind=fi.kind,
            row_index=r["row_index"],
            reference=r["reference"],
            chapitre=r["chapitre"],
            sous_chapitre=r["sous_chapitre"],
            designation=r["designation"],
            designation_norm=r["designation_norm"],
            unite=r["unite"],
            quantite=r["quantite"],
            prix_unitaire=r["prix_unitaire"],
            prix_total=r["prix_total"],
            is_chapter_row=r["is_chapter_row"],
            position_ratio=r["position_ratio"],
        )
        for r in records
    ]
    db.bulk_save_objects(lines)

    fi.sheet_name = sheet_name
    fi.header_row = header_row
    fi.column_mapping = mapping
    fi.row_count = len(records)
    fi.status = "READY"
    fi.error_message = None
    if company_name:
        fi.company_name = company_name

    project = db.query(Project).filter(Project.id == project_id).first()
    if project is not None:
        project.column_mapping = mapping

    db.commit()

    return {
        "file_id": fi.id,
        "row_count": fi.row_count,
        "nb_chapter_rows": sum(1 for r in records if r["is_chapter_row"]),
        "nb_data_rows": sum(1 for r in records if not r["is_chapter_row"]),
    }


@router.get("")
def list_files(project_id: int, db: Session = Depends(get_db)):
    files = db.query(FileImport).filter(FileImport.project_id == project_id).order_by(FileImport.imported_at).all()
    return [
        {
            "id": f.id,
            "kind": f.kind,
            "company_name": f.company_name,
            "original_filename": f.original_filename,
            "sheet_name": f.sheet_name,
            "header_row": f.header_row,
            "row_count": f.row_count,
            "column_mapping": f.column_mapping,
            "status": f.status,
            "error_message": f.error_message,
            "imported_at": f.imported_at.isoformat() if f.imported_at else None,
        }
        for f in files
    ]


@router.delete("/{file_id}")
def delete_file(project_id: int, file_id: int, db: Session = Depends(get_db)):
    fi = db.query(FileImport).filter(FileImport.id == file_id, FileImport.project_id == project_id).first()
    if not fi:
        raise HTTPException(404, "Fichier introuvable")
    try:
        Path(fi.stored_path).unlink(missing_ok=True)
    except Exception:
        pass
    db.query(LineItem).filter(LineItem.file_id == fi.id).delete()
    db.delete(fi)
    db.commit()
    return {"ok": True}
