"""Lecture et ecriture des fichiers Excel (DPGF / offres).

Gere :
  - la decouverte des feuilles et en-tetes disponibles (pour la configuration
    des colonnes par l'utilisateur) ;
  - le chargement des lignes selon une configuration de colonnes (memorisable) ;
  - le controle de la limite de 50 000 lignes ;
  - le parsing robuste des nombres (formats FR : virgule decimale, espaces
    milliers, symboles monetaires).
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pandas as pd
from openpyxl.utils import column_index_from_string
from openpyxl.utils.exceptions import InvalidFileException

from ..config import MAX_ROWS_PER_FILE
from .text_preprocessing import normalize_designation

LOGICAL_FIELDS = [
    "reference",
    "chapitre",
    "sous_chapitre",
    "designation",
    "unite",
    "quantite",
    "prix_unitaire",
    "prix_total",
]

FIELD_KEYWORDS = {
    "reference": ["reference", "ref", "repere", "n°", "no", "numero", "code", "poste"],
    "chapitre": ["chapitre", "lot", "chap", "titre 1", "partie"],
    "sous_chapitre": ["sous-chapitre", "sous chapitre", "sous-lot", "sous lot", "titre 2", "sous partie"],
    "designation": ["designation", "libelle", "description", "denomination", "intitule", "prestation", "article"],
    "unite": ["unite", "unit", "u"],
    "quantite": ["quantite", "qte", "qty", "quantité"],
    "prix_unitaire": ["prix unitaire", "pu", "p.u", "prix unit"],
    "prix_total": ["prix total", "montant", "total ht", "total", "prix ht"],
}

_NUMERIC_CLEAN_RE = re.compile(r"[^0-9,.\-]")


class ExcelReadError(Exception):
    pass


def list_sheets(path: str | Path) -> list[str]:
    try:
        xls = pd.ExcelFile(path)
        return xls.sheet_names
    except (InvalidFileException, ValueError, Exception) as exc:  # pragma: no cover
        raise ExcelReadError(f"Impossible de lire le fichier Excel : {exc}") from exc


def preview_sheet(path: str | Path, sheet_name: str | int = 0, header_row: int = 0, n_rows: int = 15) -> dict:
    """Retourne un apercu (en-tetes candidates + premieres lignes) pour aider
    l'utilisateur a configurer le mapping de colonnes."""
    raw = pd.read_excel(path, sheet_name=sheet_name, header=None, nrows=header_row + n_rows + 1, dtype=object)
    raw = raw.fillna("")
    headers_row = raw.iloc[header_row].tolist() if header_row < len(raw) else []
    headers = [str(h).strip() if str(h).strip() else _excel_col_letter(i) for i, h in enumerate(headers_row)]
    sample = raw.iloc[header_row + 1: header_row + 1 + n_rows].values.tolist()
    return {
        "headers": headers,
        "sample_rows": sample,
        "column_letters": [_excel_col_letter(i) for i in range(len(headers))],
        "suggested_mapping": suggest_mapping(headers),
    }


def _excel_col_letter(idx0: int) -> str:
    idx = idx0
    letters = ""
    idx += 1
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


def suggest_mapping(headers: list[str]) -> dict[str, str]:
    from .text_preprocessing import strip_accents

    mapping: dict[str, str] = {}
    normalized_headers = [strip_accents(str(h)).lower().strip() for h in headers]
    used_idx: set[int] = set()
    for field, keywords in FIELD_KEYWORDS.items():
        best_idx = None
        for idx, h in enumerate(normalized_headers):
            if idx in used_idx or not h:
                continue
            words = re.findall(r"[a-z0-9]+", h)
            for kw in keywords:
                # Les mots-cles courts (<=2 caracteres, ex. "u" pour Unite)
                # ne doivent matcher qu'un mot entier, pas une sous-chaine
                # (sinon "u" matche "sous-chapitre", "quantite", etc.).
                matched = (kw in words) if len(kw) <= 2 else (kw in h)
                if matched:
                    best_idx = idx
                    break
            if best_idx is not None:
                break
        if best_idx is not None:
            mapping[field] = _excel_col_letter(best_idx)
            used_idx.add(best_idx)
    return mapping


def resolve_column_index(ref: str | None, headers: list[str]) -> int | None:
    if ref is None or str(ref).strip() == "":
        return None
    ref_str = str(ref).strip()
    if re.fullmatch(r"[A-Za-z]+", ref_str):
        try:
            return column_index_from_string(ref_str.upper()) - 1
        except ValueError:
            pass
    if ref_str.isdigit():
        return int(ref_str) - 1
    ref_norm = ref_str.lower()
    for idx, h in enumerate(headers):
        if str(h).strip().lower() == ref_norm:
            return idx
    return None


def parse_number(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        try:
            if pd.isna(value):
                return None
        except Exception:
            pass
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    text = _NUMERIC_CLEAN_RE.sub("", text)
    if not text:
        return None
    if "," in text and "." in text:
        text = text.replace(",", "")
    elif "," in text:
        text = text.replace(",", ".")
    try:
        return float(text)
    except ValueError:
        return None


def load_lines(
    path: str | Path,
    sheet_name: str | int,
    header_row: int,
    mapping: dict[str, str],
) -> list[dict]:
    """Charge les lignes d'un classeur selon la configuration de colonnes.

    ``mapping`` associe chaque champ logique (LOGICAL_FIELDS) a une reference
    de colonne (lettre Excel, indice ou nom d'en-tete).
    """
    raw = pd.read_excel(path, sheet_name=sheet_name, header=None, dtype=object)
    if len(raw) - header_row - 1 > MAX_ROWS_PER_FILE:
        raise ExcelReadError(
            f"Le fichier depasse la limite de {MAX_ROWS_PER_FILE} lignes "
            f"({len(raw) - header_row - 1} lignes detectees)."
        )

    headers_row = raw.iloc[header_row].tolist() if header_row < len(raw) else []
    headers = [str(h).strip() for h in headers_row]

    col_idx = {field: resolve_column_index(mapping.get(field), headers) for field in LOGICAL_FIELDS}

    data = raw.iloc[header_row + 1:].reset_index(drop=True)
    n = len(data)
    if n == 0:
        return []

    def col_series(field: str) -> pd.Series:
        idx = col_idx.get(field)
        if idx is None or idx >= data.shape[1]:
            return pd.Series([None] * n)
        return data.iloc[:, idx]

    reference = col_series("reference")
    chapitre = col_series("chapitre").ffill()
    sous_chapitre = col_series("sous_chapitre").ffill()
    designation = col_series("designation")
    unite = col_series("unite")
    quantite = col_series("quantite")
    prix_unitaire = col_series("prix_unitaire")
    prix_total = col_series("prix_total")

    records: list[dict] = []
    for i in range(n):
        desig_raw = designation.iat[i]
        desig_str = "" if desig_raw is None else str(desig_raw).strip()
        if desig_str == "" or desig_str.lower() == "nan":
            # ligne vide (pas de designation) : on l'ignore purement et simplement
            continue

        qte = parse_number(quantite.iat[i])
        pu = parse_number(prix_unitaire.iat[i])
        pt = parse_number(prix_total.iat[i])
        if pt is None and qte is not None and pu is not None:
            pt = round(qte * pu, 2)

        is_chapter_row = qte is None and pu is None and pt is None

        ref_val = reference.iat[i]
        ref_str = None if ref_val is None else str(ref_val).strip()
        if ref_str in ("", "nan", "None"):
            ref_str = None

        chap_val = chapitre.iat[i]
        chap_str = None if chap_val is None else str(chap_val).strip() or None
        sous_val = sous_chapitre.iat[i]
        sous_str = None if sous_val is None else str(sous_val).strip() or None

        unit_val = unite.iat[i]
        unit_str = None if unit_val is None else str(unit_val).strip() or None

        records.append(
            {
                "row_index": i,
                "reference": ref_str,
                "chapitre": chap_str,
                "sous_chapitre": sous_str,
                "designation": desig_str,
                "designation_norm": normalize_designation(desig_str),
                "unite": unit_str,
                "quantite": qte,
                "prix_unitaire": pu,
                "prix_total": pt,
                "is_chapter_row": is_chapter_row,
                "position_ratio": i / max(n - 1, 1),
            }
        )

    return records
