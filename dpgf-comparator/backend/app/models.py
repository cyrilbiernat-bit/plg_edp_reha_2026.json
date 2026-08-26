from __future__ import annotations

import datetime as dt

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _now() -> dt.datetime:
    return dt.datetime.utcnow()


class ColumnMappingPreset(Base):
    """Configuration de colonnes memorisee, reutilisable entre projets."""

    __tablename__ = "column_mapping_presets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    mapping: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    domain: Mapped[str | None] = mapped_column(String(50), nullable=True)  # CVC, PLB, CFO...
    column_mapping: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    theme: Mapped[str] = mapped_column(String(10), default="light")
    status: Mapped[str] = mapped_column(String(30), default="CREATED")
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now, onupdate=_now)

    files: Mapped[list["FileImport"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class FileImport(Base):
    __tablename__ = "file_imports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    kind: Mapped[str] = mapped_column(String(10))  # DPGF | OFFER
    company_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    original_filename: Mapped[str] = mapped_column(String(500))
    stored_path: Mapped[str] = mapped_column(String(1000))
    sheet_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    header_row: Mapped[int] = mapped_column(Integer, default=0)
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    column_mapping: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    available_columns: Mapped[list | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="UPLOADED")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    imported_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now)

    project: Mapped[Project] = relationship(back_populates="files")
    lines: Mapped[list["LineItem"]] = relationship(
        back_populates="file", cascade="all, delete-orphan"
    )


class LineItem(Base):
    __tablename__ = "line_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("file_imports.id"), index=True)
    kind: Mapped[str] = mapped_column(String(10), index=True)  # DPGF | OFFER
    row_index: Mapped[int] = mapped_column(Integer)
    reference: Mapped[str | None] = mapped_column(String(200), nullable=True)
    chapitre: Mapped[str | None] = mapped_column(String(300), nullable=True)
    sous_chapitre: Mapped[str | None] = mapped_column(String(300), nullable=True)
    designation: Mapped[str | None] = mapped_column(Text, nullable=True)
    designation_norm: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    unite: Mapped[str | None] = mapped_column(String(50), nullable=True)
    quantite: Mapped[float | None] = mapped_column(Float, nullable=True)
    prix_unitaire: Mapped[float | None] = mapped_column(Float, nullable=True)
    prix_total: Mapped[float | None] = mapped_column(Float, nullable=True)
    position_ratio: Mapped[float] = mapped_column(Float, default=0.0)
    is_chapter_row: Mapped[bool] = mapped_column(Boolean, default=False)
    extra: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    file: Mapped[FileImport] = relationship(back_populates="lines")


class MatchResult(Base):
    __tablename__ = "match_results"
    __table_args__ = (
        UniqueConstraint("project_id", "offer_file_id", "offer_line_id", name="uq_match_offer_line"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    offer_file_id: Mapped[int] = mapped_column(ForeignKey("file_imports.id"), index=True)
    company_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    dpgf_line_id: Mapped[int | None] = mapped_column(ForeignKey("line_items.id"), nullable=True, index=True)
    offer_line_id: Mapped[int | None] = mapped_column(ForeignKey("line_items.id"), nullable=True, index=True)

    score_ia: Mapped[float] = mapped_column(Float, default=0.0)
    score_chapitre: Mapped[float] = mapped_column(Float, default=0.0)
    score_sous_chapitre: Mapped[float] = mapped_column(Float, default=0.0)
    score_unite: Mapped[float] = mapped_column(Float, default=0.0)
    score_quantite: Mapped[float] = mapped_column(Float, default=0.0)
    score_position: Mapped[float] = mapped_column(Float, default=0.0)
    score_global: Mapped[float] = mapped_column(Float, default=0.0)

    confidence: Mapped[str] = mapped_column(String(10), default="ROUGE")  # VERT/ORANGE/ROUGE
    level_used: Mapped[str] = mapped_column(String(15), default="AUCUN")  # APPRIS/EXACT/FUZZY/IA/AUCUN
    statut: Mapped[str] = mapped_column(String(20), default="OK")  # OK/MANQUANT/HORS_DPGF

    variant_detected: Mapped[bool] = mapped_column(Boolean, default=False)
    variant_details: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    ecart_quantite: Mapped[float | None] = mapped_column(Float, nullable=True)
    ecart_quantite_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    ecart_prix_u: Mapped[float | None] = mapped_column(Float, nullable=True)
    ecart_prix_u_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    ecart_total: Mapped[float | None] = mapped_column(Float, nullable=True)
    surcout: Mapped[float | None] = mapped_column(Float, nullable=True)
    economie: Mapped[float | None] = mapped_column(Float, nullable=True)

    price_anomaly: Mapped[str | None] = mapped_column(String(20), nullable=True)  # FAIBLE/ELEVE

    validation_status: Mapped[str] = mapped_column(String(15), default="PROPOSE")
    # PROPOSE / VALIDE / MODIFIE / FORCE / ANNULE
    validated_at: Mapped[dt.datetime | None] = mapped_column(DateTime, nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)

    alternatives: Mapped[list | None] = mapped_column(JSON, nullable=True)

    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class LearnedMatch(Base):
    """Base de connaissances metier : rapprochements valides par l'utilisateur,
    reutilisables sur de futurs projets (niveau 0 du moteur de rapprochement)."""

    __tablename__ = "learned_matches"
    __table_args__ = (
        UniqueConstraint("designation_norm_dpgf", "designation_norm_offer", name="uq_learned_pair"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    designation_norm_dpgf: Mapped[str] = mapped_column(Text, index=True)
    designation_norm_offer: Mapped[str] = mapped_column(Text, index=True)
    domain: Mapped[str | None] = mapped_column(String(50), nullable=True)
    hit_count: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=_now, onupdate=_now)
