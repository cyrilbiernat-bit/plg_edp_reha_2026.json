"""Construction du tableau de comparaison fusionne (DPGF x entreprises)."""
from __future__ import annotations

import statistics as st
from collections import defaultdict

from sqlalchemy.orm import Session

from ..models import FileImport, LineItem, MatchResult


def build_comparison_table(db: Session, project_id: int) -> dict:
    dpgf_lines = (
        db.query(LineItem)
        .filter(LineItem.project_id == project_id, LineItem.kind == "DPGF", LineItem.is_chapter_row == False)  # noqa: E712
        .order_by(LineItem.row_index)
        .all()
    )
    offer_files = (
        db.query(FileImport)
        .filter(FileImport.project_id == project_id, FileImport.kind == "OFFER")
        .all()
    )
    companies = [f.company_name or f.original_filename for f in offer_files]

    matches = db.query(MatchResult).filter(MatchResult.project_id == project_id).all()
    offer_line_ids = [m.offer_line_id for m in matches if m.offer_line_id]
    offer_lines = {
        l.id: l for l in db.query(LineItem).filter(LineItem.id.in_(offer_line_ids)).all()
    } if offer_line_ids else {}

    by_dpgf: dict[int, list[MatchResult]] = defaultdict(list)
    hors_dpgf: list[MatchResult] = []
    for m in matches:
        if m.statut == "HORS_DPGF":
            hors_dpgf.append(m)
        elif m.dpgf_line_id:
            by_dpgf[m.dpgf_line_id].append(m)

    rows = []
    for dl in dpgf_lines:
        entry = {
            "id": f"dpgf-{dl.id}",
            "dpgf_line_id": dl.id,
            "reference": dl.reference,
            "chapitre": dl.chapitre,
            "sous_chapitre": dl.sous_chapitre,
            "designation": dl.designation,
            "unite": dl.unite,
            "quantite_dpgf": dl.quantite,
            "prix_unitaire_dpgf": dl.prix_unitaire,
            "prix_total_dpgf": dl.prix_total,
            "prix": {},
            "statut_global": "MANQUANT",
            "commentaires": [],
        }
        prices = []
        worst_confidence_rank = -1
        confidence_rank = {"ROUGE": 0, "ORANGE": 1, "VERT": 2}
        any_ok = False
        for m in by_dpgf.get(dl.id, []):
            company = m.company_name or "?"
            ol = offer_lines.get(m.offer_line_id) if m.offer_line_id else None
            cell = {
                "match_id": m.id,
                "statut": m.statut,
                "confidence": m.confidence,
                "score_global": m.score_global,
                "level_used": m.level_used,
                "prix_unitaire": ol.prix_unitaire if ol else None,
                "prix_total": ol.prix_total if ol else None,
                "quantite": ol.quantite if ol else None,
                "designation_offre": ol.designation if ol else None,
                "ecart_quantite": m.ecart_quantite,
                "ecart_quantite_pct": m.ecart_quantite_pct,
                "ecart_prix_u": m.ecart_prix_u,
                "ecart_prix_u_pct": m.ecart_prix_u_pct,
                "ecart_total": m.ecart_total,
                "surcout": m.surcout,
                "economie": m.economie,
                "variant_detected": m.variant_detected,
                "variant_details": m.variant_details,
                "price_anomaly": m.price_anomaly,
                "validation_status": m.validation_status,
                "comment": m.comment,
                "alternatives": m.alternatives,
            }
            entry["prix"][company] = cell
            if m.statut == "OK":
                any_ok = True
                if ol and ol.prix_unitaire is not None:
                    prices.append(ol.prix_unitaire)
                rank = confidence_rank.get(m.confidence, 0)
                if worst_confidence_rank == -1 or rank < worst_confidence_rank:
                    worst_confidence_rank = rank
                if m.variant_detected:
                    entry["commentaires"].append(f"{company}: variante technique detectee")
                if m.price_anomaly:
                    entry["commentaires"].append(f"{company}: anomalie tarifaire ({m.price_anomaly})")

        if any_ok:
            entry["statut_global"] = {0: "CONTROLE", 1: "VERIFICATION", 2: "VALIDE"}.get(worst_confidence_rank, "CONTROLE")
        else:
            entry["statut_global"] = "MANQUANT"
            entry["commentaires"].append("Absent de toutes les offres")

        if prices:
            entry["prix_moyen"] = round(sum(prices) / len(prices), 2)
            entry["prix_mini"] = round(min(prices), 2)
            entry["prix_maxi"] = round(max(prices), 2)
            entry["prix_median"] = round(st.median(prices), 2)
        else:
            entry["prix_moyen"] = entry["prix_mini"] = entry["prix_maxi"] = entry["prix_median"] = None

        entry["commentaires"] = " | ".join(entry["commentaires"]) if entry["commentaires"] else ""
        rows.append(entry)

    extra_rows = []
    for m in hors_dpgf:
        ol = offer_lines.get(m.offer_line_id) if m.offer_line_id else None
        company = m.company_name or "?"
        extra_rows.append(
            {
                "id": f"extra-{m.id}",
                "dpgf_line_id": None,
                "reference": ol.reference if ol else None,
                "chapitre": ol.chapitre if ol else None,
                "sous_chapitre": ol.sous_chapitre if ol else None,
                "designation": ol.designation if ol else None,
                "unite": ol.unite if ol else None,
                "quantite_dpgf": None,
                "prix_unitaire_dpgf": None,
                "prix_total_dpgf": None,
                "statut_global": "HORS_DPGF",
                "entreprise": company,
                "prix_unitaire": ol.prix_unitaire if ol else None,
                "prix_total": ol.prix_total if ol else None,
                "match_id": m.id,
                "validation_status": m.validation_status,
                "comment": m.comment,
                "commentaires": f"Ligne presente uniquement dans l'offre {company}",
                "prix": {},
                "prix_moyen": None, "prix_mini": None, "prix_maxi": None, "prix_median": None,
            }
        )

    return {"companies": companies, "rows": rows, "extra_rows": extra_rows}
