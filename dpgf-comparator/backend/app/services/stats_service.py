"""Analyse statistique, anomalies tarifaires et analyse par chapitre."""
from __future__ import annotations

import statistics as st
from collections import defaultdict

from sqlalchemy.orm import Session

from .. import config
from ..models import FileImport, LineItem, MatchResult


def compute_price_anomalies(db: Session, project_id: int) -> None:
    matches = (
        db.query(MatchResult)
        .filter(MatchResult.project_id == project_id, MatchResult.statut == "OK")
        .all()
    )
    offer_line_ids = [m.offer_line_id for m in matches if m.offer_line_id]
    offer_lines = {
        l.id: l for l in db.query(LineItem).filter(LineItem.id.in_(offer_line_ids)).all()
    } if offer_line_ids else {}

    by_dpgf: dict[int, list[MatchResult]] = defaultdict(list)
    for m in matches:
        if m.dpgf_line_id:
            by_dpgf[m.dpgf_line_id].append(m)

    for dpgf_id, group in by_dpgf.items():
        prices = []
        for m in group:
            ol = offer_lines.get(m.offer_line_id)
            if ol and ol.prix_unitaire is not None and ol.prix_unitaire > 0:
                prices.append((m, ol.prix_unitaire))
        if len(prices) < 2:
            continue
        values = [p for _, p in prices]
        median = st.median(values)
        if median <= 0:
            continue
        for m, price in prices:
            ratio = price / median
            if ratio < config.PRICE_ANOMALY_LOW_RATIO:
                m.price_anomaly = "FAIBLE"
            elif ratio > config.PRICE_ANOMALY_HIGH_RATIO:
                m.price_anomaly = "ELEVE"
            else:
                m.price_anomaly = None
    db.commit()


def line_price_stats(db: Session, project_id: int, dpgf_line_id: int) -> dict:
    matches = (
        db.query(MatchResult)
        .filter(
            MatchResult.project_id == project_id,
            MatchResult.dpgf_line_id == dpgf_line_id,
            MatchResult.statut == "OK",
        )
        .all()
    )
    offer_line_ids = [m.offer_line_id for m in matches if m.offer_line_id]
    offer_lines = {
        l.id: l for l in db.query(LineItem).filter(LineItem.id.in_(offer_line_ids)).all()
    } if offer_line_ids else {}
    prices = [
        offer_lines[m.offer_line_id].prix_unitaire
        for m in matches
        if m.offer_line_id in offer_lines and offer_lines[m.offer_line_id].prix_unitaire is not None
    ]
    if not prices:
        return {"min": None, "max": None, "mean": None, "median": None, "count": 0}
    return {
        "min": round(min(prices), 2),
        "max": round(max(prices), 2),
        "mean": round(sum(prices) / len(prices), 2),
        "median": round(st.median(prices), 2),
        "count": len(prices),
    }


def compute_chapter_analysis(db: Session, project_id: int) -> list[dict]:
    dpgf_lines = (
        db.query(LineItem)
        .filter(LineItem.project_id == project_id, LineItem.kind == "DPGF", LineItem.is_chapter_row == False)  # noqa: E712
        .all()
    )
    offer_files = (
        db.query(FileImport)
        .filter(FileImport.project_id == project_id, FileImport.kind == "OFFER")
        .all()
    )
    offer_lines_all = (
        db.query(LineItem)
        .filter(LineItem.project_id == project_id, LineItem.kind == "OFFER", LineItem.is_chapter_row == False)  # noqa: E712
        .all()
    )
    file_company = {f.id: (f.company_name or f.original_filename) for f in offer_files}

    chapters: dict[str, dict] = {}

    def bucket(chap: str | None) -> str:
        return (chap or "Sans chapitre").strip() or "Sans chapitre"

    for dl in dpgf_lines:
        key = bucket(dl.chapitre)
        chapters.setdefault(key, {"chapitre": key, "total_dpgf": 0.0, "par_entreprise": defaultdict(float), "nb_lignes_dpgf": 0})
        chapters[key]["total_dpgf"] += dl.prix_total or 0.0
        chapters[key]["nb_lignes_dpgf"] += 1

    for ol in offer_lines_all:
        key = bucket(ol.chapitre)
        chapters.setdefault(key, {"chapitre": key, "total_dpgf": 0.0, "par_entreprise": defaultdict(float), "nb_lignes_dpgf": 0})
        company = file_company.get(ol.file_id, "?")
        chapters[key]["par_entreprise"][company] += ol.prix_total or 0.0

    result = []
    for key, val in chapters.items():
        result.append(
            {
                "chapitre": key,
                "total_dpgf": round(val["total_dpgf"], 2),
                "nb_lignes_dpgf": val["nb_lignes_dpgf"],
                "par_entreprise": {k: round(v, 2) for k, v in val["par_entreprise"].items()},
            }
        )
    result.sort(key=lambda r: r["total_dpgf"], reverse=True)
    return result


def compute_dashboard_data(db: Session, project_id: int) -> dict:
    offer_files = (
        db.query(FileImport)
        .filter(FileImport.project_id == project_id, FileImport.kind == "OFFER")
        .all()
    )
    dpgf_total = (
        db.query(LineItem)
        .filter(LineItem.project_id == project_id, LineItem.kind == "DPGF", LineItem.is_chapter_row == False)  # noqa: E712
        .all()
    )
    dpgf_total_amount = sum(l.prix_total or 0.0 for l in dpgf_total)

    totals_by_company = {"DPGF (reference)": round(dpgf_total_amount, 2)}
    for f in offer_files:
        lines = (
            db.query(LineItem)
            .filter(LineItem.file_id == f.id, LineItem.is_chapter_row == False)  # noqa: E712
            .all()
        )
        totals_by_company[f.company_name or f.original_filename] = round(
            sum(l.prix_total or 0.0 for l in lines), 2
        )

    chapter_analysis = compute_chapter_analysis(db, project_id)

    matches = db.query(MatchResult).filter(MatchResult.project_id == project_id).all()
    ecarts_pct = [m.ecart_total for m in matches if m.statut == "OK" and m.ecart_total is not None]
    buckets = [-100, -50, -25, -10, -5, 0, 5, 10, 25, 50, 100, 10_000_000]
    labels = ["<-50%", "-50/-25%", "-25/-10%", "-10/-5%", "-5/0%", "0/5%", "5/10%", "10/25%", "25/50%", "50/100%", ">100%"]
    hist_pct = [m.ecart_prix_u_pct for m in matches if m.statut == "OK" and m.ecart_prix_u_pct is not None]
    histogram = [0] * len(labels)
    edges = [-50, -25, -10, -5, 0, 5, 10, 25, 50, 100]
    for v in hist_pct:
        placed = False
        for i, e in enumerate(edges):
            if v < e:
                histogram[i] += 1
                placed = True
                break
        if not placed:
            histogram[-1] += 1

    missing_by_company: dict[str, int] = defaultdict(int)
    variants_by_company: dict[str, int] = defaultdict(int)
    variant_types: dict[str, int] = defaultdict(int)
    hors_dpgf_by_company: dict[str, int] = defaultdict(int)
    confidence_counts = {"VERT": 0, "ORANGE": 0, "ROUGE": 0}

    for m in matches:
        company = m.company_name or "?"
        if m.statut == "MANQUANT":
            missing_by_company[company] += 1
        if m.statut == "HORS_DPGF":
            hors_dpgf_by_company[company] += 1
        if m.statut == "OK":
            confidence_counts[m.confidence] = confidence_counts.get(m.confidence, 0) + 1
            if m.variant_detected:
                variants_by_company[company] += 1
                for k in (m.variant_details or {}):
                    variant_types[k] += 1

    heatmap = []
    companies = sorted({m.company_name or "?" for m in matches})
    chap_keys = [c["chapitre"] for c in chapter_analysis]
    for chap in chapter_analysis:
        row = {"chapitre": chap["chapitre"]}
        for company in companies:
            offer_total = chap["par_entreprise"].get(company, 0.0)
            base = chap["total_dpgf"] or 1.0
            row[company] = round((offer_total - chap["total_dpgf"]) / base * 100.0, 1) if chap["total_dpgf"] else None
        heatmap.append(row)

    return {
        "totaux_par_entreprise": totals_by_company,
        "analyse_chapitres": chapter_analysis,
        "histogramme_ecarts": {"labels": labels, "values": histogram},
        "lignes_manquantes_par_entreprise": dict(missing_by_company),
        "hors_dpgf_par_entreprise": dict(hors_dpgf_by_company),
        "variantes_par_entreprise": dict(variants_by_company),
        "variantes_par_type": dict(variant_types),
        "repartition_confiance": confidence_counts,
        "heatmap_ecarts_chapitre": heatmap,
        "entreprises": companies,
    }
