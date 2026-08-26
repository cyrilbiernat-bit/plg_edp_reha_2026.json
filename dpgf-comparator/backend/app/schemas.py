from __future__ import annotations

from pydantic import BaseModel, Field


class ColumnMapping(BaseModel):
    reference: str | None = None
    chapitre: str | None = None
    sous_chapitre: str | None = None
    designation: str | None = None
    unite: str | None = None
    quantite: str | None = None
    prix_unitaire: str | None = None
    prix_total: str | None = None


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    domain: str | None = None


class ProjectUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    domain: str | None = None
    theme: str | None = None
    column_mapping: ColumnMapping | None = None


class ImportConfig(BaseModel):
    sheet_name: str
    header_row: int = 0
    mapping: ColumnMapping
    company_name: str | None = None
    save_as_preset: str | None = None


class ValidationAction(BaseModel):
    comment: str | None = None
    dpgf_line_id: int | None = None


class MappingPresetCreate(BaseModel):
    name: str
    mapping: ColumnMapping
