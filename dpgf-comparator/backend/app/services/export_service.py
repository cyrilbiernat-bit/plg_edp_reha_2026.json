"""Export Excel complet (comparaison, lignes manquantes, variantes,
synthese financiere, statistiques) avec conservation des couleurs de statut.
"""
from __future__ import annotations

import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from ..models import MatchResult
from . import comparison_service, stats_service
from .variant_detector import VARIANT_LABELS

FILL_GREEN = PatternFill(start_color="C6EFCE", end_color="C6EFCE", fill_type="solid")
FILL_ORANGE = PatternFill(start_color="FFEB9C", end_color="FFEB9C", fill_type="solid")
FILL_RED = PatternFill(start_color="FFC7CE", end_color="FFC7CE", fill_type="solid")
FILL_HEADER = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
FONT_HEADER = Font(color="FFFFFF", bold=True)


def _fill_for_statut(statut: str) -> PatternFill | None:
    if statut in ("VALIDE",):
        return FILL_GREEN
    if statut in ("VERIFICATION", "HORS_DPGF"):
        return FILL_ORANGE
    if statut in ("CONTROLE", "MANQUANT"):
        return FILL_RED
    return None


def _write_header(ws, headers: list[str]) -> None:
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = FILL_HEADER
        cell.font = FONT_HEADER
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws.freeze_panes = "A2"


def _autosize(ws, widths: list[int]) -> None:
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = max(10, min(w, 60))


def export_project_to_excel(db: Session, project_id: int) -> bytes:
    table = comparison_service.build_comparison_table(db, project_id)
    companies = table["companies"]
    rows = table["rows"]
    extra_rows = table["extra_rows"]

    wb = Workbook()

    # ------------------------------------------------------------------
    # Feuille 1 : Comparaison
    # ------------------------------------------------------------------
    ws = wb.active
    ws.title = "Comparaison"
    headers = ["Reference", "Chapitre", "Sous-chapitre", "Designation", "Unite", "Quantite DPGF", "PU DPGF", "Total DPGF"]
    for c in companies:
        headers += [f"PU {c}", f"Total {c}", f"Ecart % {c}", f"Statut {c}"]
    headers += ["Prix moyen", "Prix mini", "Prix maxi", "Indice IA", "Statut", "Commentaires"]
    _write_header(ws, headers)

    for r in rows + extra_rows:
        if "prix" in r and r["prix"]:
            values = [r["reference"], r["chapitre"], r["sous_chapitre"], r["designation"], r["unite"],
                      r.get("quantite_dpgf"), r.get("prix_unitaire_dpgf"), r.get("prix_total_dpgf")]
            worst_score = None
            for c in companies:
                cell = r["prix"].get(c)
                if cell:
                    values += [cell.get("prix_unitaire"), cell.get("prix_total"), cell.get("ecart_prix_u_pct"), cell.get("statut")]
                    if cell.get("statut") == "OK":
                        sc = cell.get("score_global")
                        if worst_score is None or (sc is not None and sc < worst_score):
                            worst_score = sc
                else:
                    values += [None, None, None, "MANQUANT"]
            values += [r.get("prix_moyen"), r.get("prix_mini"), r.get("prix_maxi"), worst_score, r["statut_global"], r.get("commentaires", "")]
        else:
            values = [r["reference"], r["chapitre"], r["sous_chapitre"], r["designation"], r["unite"], None, None, None]
            for c in companies:
                if r.get("entreprise") == c:
                    values += [r.get("prix_unitaire"), r.get("prix_total"), None, "HORS_DPGF"]
                else:
                    values += [None, None, None, None]
            values += [None, None, None, None, r["statut_global"], r.get("commentaires", "")]
        ws.append(values)
        fill = _fill_for_statut(r["statut_global"])
        if fill:
            for col_idx in range(1, len(headers) + 1):
                ws.cell(row=ws.max_row, column=col_idx).fill = fill

    _autosize(ws, [14, 22, 22, 45, 8] + [8, 10, 10, 12] * len(companies) + [10, 10, 10, 10, 14, 40])

    # ------------------------------------------------------------------
    # Feuille 2 : Lignes manquantes
    # ------------------------------------------------------------------
    ws2 = wb.create_sheet("Lignes manquantes")
    _write_header(ws2, ["Reference", "Chapitre", "Sous-chapitre", "Designation", "Unite", "Quantite DPGF", "PU DPGF", "Total DPGF", "Entreprise(s) concernee(s)"])
    for r in rows:
        if r["statut_global"] == "MANQUANT":
            ws2.append([r["reference"], r["chapitre"], r["sous_chapitre"], r["designation"], r["unite"],
                        r.get("quantite_dpgf"), r.get("prix_unitaire_dpgf"), r.get("prix_total_dpgf"), ", ".join(companies)])
            for col_idx in range(1, 10):
                ws2.cell(row=ws2.max_row, column=col_idx).fill = FILL_RED
    _autosize(ws2, [14, 22, 22, 45, 8, 12, 10, 10, 30])

    # ------------------------------------------------------------------
    # Feuille 3 : Variantes techniques
    # ------------------------------------------------------------------
    ws3 = wb.create_sheet("Variantes techniques")
    _write_header(ws3, ["Reference", "Chapitre", "Designation DPGF", "Entreprise", "Designation offre", "Attribut", "Valeur DPGF", "Valeur offre"])
    for r in rows:
        for company, cell in r.get("prix", {}).items():
            if cell.get("variant_detected") and cell.get("variant_details"):
                for attr, vals in cell["variant_details"].items():
                    ws3.append([
                        r["reference"], r["chapitre"], r["designation"], company, cell.get("designation_offre"),
                        VARIANT_LABELS.get(attr, attr), vals.get("dpgf"), vals.get("offre"),
                    ])
                    ws3.cell(row=ws3.max_row, column=6).fill = FILL_ORANGE
    _autosize(ws3, [14, 22, 45, 18, 45, 22, 16, 16])

    # ------------------------------------------------------------------
    # Feuille 4 : Synthese financiere
    # ------------------------------------------------------------------
    ws4 = wb.create_sheet("Synthese financiere")
    dash = stats_service.compute_dashboard_data(db, project_id)
    _write_header(ws4, ["Entreprise", "Montant total (EUR)"])
    for company, total in dash["totaux_par_entreprise"].items():
        ws4.append([company, total])
    ws4.append([])
    ws4.append(["Surcout total et economie totale par entreprise"])
    ws4.cell(row=ws4.max_row, column=1).font = Font(bold=True)
    _write_header_row(ws4, ["Entreprise", "Surcout total (EUR)", "Economie totale (EUR)"])
    matches = db.query(MatchResult).filter(MatchResult.project_id == project_id, MatchResult.statut == "OK").all()
    agg: dict[str, dict] = {}
    for m in matches:
        c = m.company_name or "?"
        agg.setdefault(c, {"surcout": 0.0, "economie": 0.0})
        agg[c]["surcout"] += m.surcout or 0.0
        agg[c]["economie"] += m.economie or 0.0
    for c, v in agg.items():
        ws4.append([c, round(v["surcout"], 2), round(v["economie"], 2)])
    ws4.append([])
    ws4.append(["Analyse par chapitre"])
    ws4.cell(row=ws4.max_row, column=1).font = Font(bold=True)
    chap_headers = ["Chapitre", "Total DPGF"] + companies
    _write_header_row(ws4, chap_headers)
    for chap in dash["analyse_chapitres"]:
        row = [chap["chapitre"], chap["total_dpgf"]] + [chap["par_entreprise"].get(c, 0.0) for c in companies]
        ws4.append(row)
    _autosize(ws4, [30, 20, 20, 20, 20, 20, 20])

    # ------------------------------------------------------------------
    # Feuille 5 : Statistiques
    # ------------------------------------------------------------------
    ws5 = wb.create_sheet("Statistiques")
    _write_header(ws5, ["Reference", "Chapitre", "Designation", "Prix mini", "Prix maxi", "Prix moyen", "Prix median", "Anomalie(s)"])
    for r in rows:
        anomalies = [f"{c}: {cell.get('price_anomaly')}" for c, cell in r.get("prix", {}).items() if cell.get("price_anomaly")]
        if r.get("prix_moyen") is not None:
            ws5.append([r["reference"], r["chapitre"], r["designation"], r.get("prix_mini"), r.get("prix_maxi"),
                        r.get("prix_moyen"), r.get("prix_median"), ", ".join(anomalies)])
            if anomalies:
                for col_idx in range(1, 9):
                    ws5.cell(row=ws5.max_row, column=col_idx).fill = FILL_ORANGE
    _autosize(ws5, [14, 22, 45, 12, 12, 12, 12, 30])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _write_header_row(ws, headers: list[str]) -> None:
    ws.append(headers)
    row = ws.max_row
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=row, column=col_idx)
        cell.font = Font(bold=True)
