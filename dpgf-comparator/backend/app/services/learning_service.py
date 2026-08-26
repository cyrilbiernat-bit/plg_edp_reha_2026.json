"""Validation utilisateur (accepter / modifier / forcer / annuler) et
apprentissage : constitution progressive d'une base de connaissances metier
reutilisable sur de futurs projets.
"""
from __future__ import annotations

import datetime as dt

from sqlalchemy.orm import Session

from ..models import LearnedMatch, LineItem, MatchResult
from . import matching_engine
from .variant_detector import compare_attributes


def record_learned_match(db: Session, dpgf_norm: str, offer_norm: str, domain: str | None = None) -> None:
    if not dpgf_norm or not offer_norm:
        return
    existing = (
        db.query(LearnedMatch)
        .filter(
            LearnedMatch.designation_norm_dpgf == dpgf_norm,
            LearnedMatch.designation_norm_offer == offer_norm,
        )
        .first()
    )
    if existing:
        existing.hit_count += 1
        existing.updated_at = dt.datetime.utcnow()
    else:
        db.add(LearnedMatch(designation_norm_dpgf=dpgf_norm, designation_norm_offer=offer_norm, domain=domain))
    db.commit()


def _release_dpgf_line(db: Session, project_id: int, offer_file_id: int, dpgf_line_id: int | None, exclude_match_id: int) -> None:
    if not dpgf_line_id:
        return
    other = (
        db.query(MatchResult)
        .filter(
            MatchResult.project_id == project_id,
            MatchResult.offer_file_id == offer_file_id,
            MatchResult.dpgf_line_id == dpgf_line_id,
            MatchResult.id != exclude_match_id,
        )
        .first()
    )
    if other is None:
        db.add(
            MatchResult(
                project_id=project_id,
                offer_file_id=offer_file_id,
                dpgf_line_id=dpgf_line_id,
                offer_line_id=None,
                statut="MANQUANT",
                confidence="ROUGE",
                level_used="AUCUN",
                validation_status="PROPOSE",
            )
        )


def _claim_dpgf_line(db: Session, project_id: int, offer_file_id: int, dpgf_line_id: int | None) -> None:
    if not dpgf_line_id:
        return
    orphan = (
        db.query(MatchResult)
        .filter(
            MatchResult.project_id == project_id,
            MatchResult.offer_file_id == offer_file_id,
            MatchResult.dpgf_line_id == dpgf_line_id,
            MatchResult.offer_line_id.is_(None),
            MatchResult.statut == "MANQUANT",
        )
        .first()
    )
    if orphan is not None:
        db.delete(orphan)


def get_match(db: Session, match_id: int) -> MatchResult:
    m = db.query(MatchResult).filter(MatchResult.id == match_id).first()
    if m is None:
        raise ValueError("Rapprochement introuvable.")
    return m


def _recompute_scores(db: Session, m: MatchResult, dpgf_line_id: int | None) -> None:
    if dpgf_line_id is None or m.offer_line_id is None:
        m.score_ia = m.score_chapitre = m.score_sous_chapitre = 0.0
        m.score_unite = m.score_quantite = m.score_position = 0.0
        m.score_global = 0.0
        m.confidence = "ROUGE"
        m.level_used = "AUCUN"
        m.variant_detected = False
        m.variant_details = None
        m.ecart_quantite = m.ecart_quantite_pct = None
        m.ecart_prix_u = m.ecart_prix_u_pct = None
        m.ecart_total = m.surcout = m.economie = None
        return

    dl = db.query(LineItem).filter(LineItem.id == dpgf_line_id).first()
    ol = db.query(LineItem).filter(LineItem.id == m.offer_line_id).first()
    if dl is None or ol is None:
        return

    from . import embeddings
    import numpy as np

    try:
        va = embeddings.encode_texts([dl.designation], prefix="passage: ")
        vb = embeddings.encode_texts([ol.designation], prefix="query: ")
        ia_score = float(np.dot(va[0], vb[0])) * 100.0
        ia_score = max(0.0, min(100.0, ia_score))
    except Exception:
        from rapidfuzz import fuzz

        ia_score = float(fuzz.token_sort_ratio(dl.designation_norm or "", ol.designation_norm or ""))

    sc_chap = matching_engine.score_chapitre(dl, ol)
    sc_sous = matching_engine.score_sous_chapitre(dl, ol)
    sc_unite = matching_engine.score_unite(dl, ol)
    sc_qte = matching_engine.score_quantite(dl, ol)
    sc_pos = matching_engine.score_position(dl, ol)
    score_global = matching_engine.compute_score_global(ia_score, sc_chap, sc_sous, sc_unite, sc_qte, sc_pos)

    variant = compare_attributes(dl.designation, ol.designation)

    m.score_ia = round(ia_score, 2)
    m.score_chapitre = round(sc_chap, 2)
    m.score_sous_chapitre = round(sc_sous, 2)
    m.score_unite = round(sc_unite, 2)
    m.score_quantite = round(sc_qte, 2)
    m.score_position = round(sc_pos, 2)
    m.score_global = score_global
    m.confidence = matching_engine.confidence_from_score(score_global)
    m.variant_detected = variant["variant_detected"]
    m.variant_details = variant["details"] if variant["variant_detected"] else None

    if dl.quantite is not None and ol.quantite is not None:
        m.ecart_quantite = round(ol.quantite - dl.quantite, 4)
        m.ecart_quantite_pct = round(m.ecart_quantite / dl.quantite * 100.0, 2) if dl.quantite else None
    if dl.prix_unitaire is not None and ol.prix_unitaire is not None:
        m.ecart_prix_u = round(ol.prix_unitaire - dl.prix_unitaire, 4)
        m.ecart_prix_u_pct = round(m.ecart_prix_u / dl.prix_unitaire * 100.0, 2) if dl.prix_unitaire else None
    if dl.prix_total is not None and ol.prix_total is not None:
        m.ecart_total = round(ol.prix_total - dl.prix_total, 2)
        m.surcout = round(max(m.ecart_total, 0.0), 2)
        m.economie = round(max(-m.ecart_total, 0.0), 2)


def accept_match(db: Session, match_id: int, comment: str | None = None) -> MatchResult:
    m = get_match(db, match_id)
    m.validation_status = "VALIDE"
    m.validated_at = dt.datetime.utcnow()
    if comment:
        m.comment = comment
    if m.dpgf_line_id and m.offer_line_id:
        dl = db.query(LineItem).filter(LineItem.id == m.dpgf_line_id).first()
        ol = db.query(LineItem).filter(LineItem.id == m.offer_line_id).first()
        if dl and ol:
            record_learned_match(db, dl.designation_norm, ol.designation_norm)
    db.commit()
    db.refresh(m)
    return m


def modify_match(db: Session, match_id: int, new_dpgf_line_id: int | None, comment: str | None = None) -> MatchResult:
    m = get_match(db, match_id)
    old_dpgf_id = m.dpgf_line_id
    if old_dpgf_id != new_dpgf_line_id:
        _release_dpgf_line(db, m.project_id, m.offer_file_id, old_dpgf_id, m.id)
        _claim_dpgf_line(db, m.project_id, m.offer_file_id, new_dpgf_line_id)
    m.dpgf_line_id = new_dpgf_line_id
    m.statut = "OK" if new_dpgf_line_id else "HORS_DPGF"
    m.level_used = "MANUEL"
    m.validation_status = "MODIFIE"
    if comment:
        m.comment = comment
    _recompute_scores(db, m, new_dpgf_line_id)
    if new_dpgf_line_id and m.offer_line_id:
        dl = db.query(LineItem).filter(LineItem.id == new_dpgf_line_id).first()
        ol = db.query(LineItem).filter(LineItem.id == m.offer_line_id).first()
        if dl and ol:
            record_learned_match(db, dl.designation_norm, ol.designation_norm)
    db.commit()
    db.refresh(m)
    return m


def force_match(db: Session, match_id: int, new_dpgf_line_id: int, comment: str | None = None) -> MatchResult:
    m = get_match(db, match_id)
    old_dpgf_id = m.dpgf_line_id
    if old_dpgf_id != new_dpgf_line_id:
        _release_dpgf_line(db, m.project_id, m.offer_file_id, old_dpgf_id, m.id)
        _claim_dpgf_line(db, m.project_id, m.offer_file_id, new_dpgf_line_id)
    m.dpgf_line_id = new_dpgf_line_id
    m.statut = "OK"
    m.level_used = "FORCE"
    m.validation_status = "FORCE"
    m.score_global = 100.0
    m.confidence = "VERT"
    if comment:
        m.comment = comment
    _recompute_scores(db, m, new_dpgf_line_id)
    # Un rapprochement force est considere valide par definition (decision humaine)
    m.confidence = "VERT"
    m.score_global = max(m.score_global, 95.0)
    if m.offer_line_id:
        dl = db.query(LineItem).filter(LineItem.id == new_dpgf_line_id).first()
        ol = db.query(LineItem).filter(LineItem.id == m.offer_line_id).first()
        if dl and ol:
            record_learned_match(db, dl.designation_norm, ol.designation_norm)
    db.commit()
    db.refresh(m)
    return m


def cancel_match(db: Session, match_id: int, comment: str | None = None) -> MatchResult:
    m = get_match(db, match_id)
    old_dpgf_id = m.dpgf_line_id
    if old_dpgf_id:
        _release_dpgf_line(db, m.project_id, m.offer_file_id, old_dpgf_id, m.id)
    m.dpgf_line_id = None
    m.statut = "HORS_DPGF" if m.offer_line_id else "MANQUANT"
    m.level_used = "AUCUN"
    m.validation_status = "ANNULE"
    if comment:
        m.comment = comment
    _recompute_scores(db, m, None)
    db.commit()
    db.refresh(m)
    return m
