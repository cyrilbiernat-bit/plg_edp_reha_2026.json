#!/usr/bin/env python3
"""
Rapprochement automatisé CLEVIA -> DPGF
========================================

Met à jour l'onglet DPGF d'un classeur Excel afin qu'il contienne
l'intégralité des désignations présentes dans l'onglet CLEVIA, en
respectant le cahier des charges suivant :

- correspondance des colonnes source/cible (configurable, valeurs par
  défaut : CLEVIA B/D/E -> DPGF E/P/Q) ;
- normalisation des désignations avant comparaison (espaces, casse,
  caractères invisibles) ;
- mise à jour des quantités et prix unitaires des lignes existantes ;
- insertion des lignes manquantes à l'emplacement le plus cohérent,
  avec conservation des formules/bordures/formats de la ligne voisine
  et mise en évidence en rouge ;
- décalage automatique (best effort) des formules existantes du DPGF
  après insertion de lignes, pour conserver sous-totaux et totaux ;
- aucune suppression de ligne existante ;
- gestion et traçabilité des doublons de désignation ;
- génération d'un onglet ``Rapport_Ecarts`` récapitulatif ;
- export du résultat vers ``DPGF_RAPPROCHEMENT_FINAL.xlsx``.

Ce script est prévu pour être exécuté en ligne de commande (voir
``python rapprocher_clevia_dpgf.py --help``) sur le classeur réel, afin
de traiter en quelques secondes des bordereaux de 15 000+ lignes -- un
volume incompatible avec une réécriture ligne par ligne dans une
conversation.

Limites connues (best effort, documentées dans le README) :
- le décalage automatique des formules est fondé sur une analyse des
  références de cellules par expression régulière ; les formules très
  inhabituelles (OFFSET, INDIRECT, plages nommées, références 3D...)
  peuvent nécessiter une vérification manuelle après traitement ;
- une ligne cible dont la colonne "désignation" est vide (ligne de
  sous-total, séparateur, etc.) n'est jamais considérée comme
  candidate au rapprochement, ce qui évite de la modifier par erreur.
"""

from __future__ import annotations

import argparse
import copy
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from openpyxl import load_workbook
from openpyxl.formula.translate import Translator
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

# ---------------------------------------------------------------------------
# Configuration par défaut (cahier des charges)
# ---------------------------------------------------------------------------

DEFAULT_SOURCE_SHEET = "CLEVIA"
DEFAULT_TARGET_SHEET = "DPGF"

DEFAULT_SOURCE_COL_DESIGNATION = "B"
DEFAULT_SOURCE_COL_QUANTITE = "D"
DEFAULT_SOURCE_COL_PRIX = "E"

DEFAULT_TARGET_COL_DESIGNATION = "E"
DEFAULT_TARGET_COL_QUANTITE = "P"
DEFAULT_TARGET_COL_PRIX = "Q"

DEFAULT_OUTPUT_FILENAME = "DPGF_RAPPROCHEMENT_FINAL.xlsx"
DEFAULT_REPORT_SHEET = "Rapport_Ecarts"

# Colonnes "de contexte" du DPGF (unité, lot, chapitre, code article...) à
# recopier telles quelles (valeur, pas seulement le style) depuis la ligne
# voisine sur chaque ligne insérée, afin que ces colonnes restent cohérentes
# et permettent la comparaison visuelle avec les lignes existantes. Une
# formule présente dans ces colonnes reste traduite (comme pour les autres
# colonnes) plutôt que recopiée telle quelle.
DEFAULT_CONTEXT_COLUMNS = ["F", "G", "H", "I"]

RED_FONT_COLOR = "FFCC0000"       # police rouge
RED_FILL_COLOR = "FFFDE0E0"       # fond rouge clair

REPORT_HEADER_FILL = "FFDDEBF7"


# ---------------------------------------------------------------------------
# Normalisation
# ---------------------------------------------------------------------------

_INVISIBLE_CATEGORIES = {"Cc", "Cf"}


def normalize(text: Optional[object]) -> str:
    """Normalise une désignation pour comparaison (voir cahier des charges).

    - supprime les caractères invisibles (contrôle, format, BOM...) ;
    - remplace les espaces insécables et assimilés par un espace simple ;
    - réduit les espaces multiples à un seul espace ;
    - supprime les espaces en début/fin ;
    - ignore la casse (casefold, plus robuste que .lower() pour l'unicode).
    """

    if text is None:
        return ""
    text = str(text)
    cleaned_chars = []
    for ch in text:
        if unicodedata.category(ch) in _INVISIBLE_CATEGORIES:
            continue
        cleaned_chars.append(ch)
    text = "".join(cleaned_chars)
    # Espaces insécables / diverses variantes unicode -> espace simple
    text = re.sub(r"[\u00A0\u2000-\u200A\u202F\u205F\u3000]", " ", text)
    text = re.sub(r"\s+", " ", text)
    text = text.strip()
    return text.casefold()


# ---------------------------------------------------------------------------
# Structures de données
# ---------------------------------------------------------------------------

@dataclass
class SourceRow:
    row: int
    designation_raw: str
    designation_norm: str
    quantite: object
    prix: object


@dataclass
class MatchResult:
    source: SourceRow
    target_row: int
    context_values: Dict[str, object] = field(default_factory=dict)


@dataclass
class DuplicateInfo:
    designation_norm: str
    designation_raw: str
    source_row: int
    candidate_rows: List[int]
    chosen_row: int
    remark: str


@dataclass
class InsertedItem:
    source: SourceRow
    anchor_old_row: int
    final_row: int = 0
    context_values: Dict[str, object] = field(default_factory=dict)


@dataclass
class ReconciliationResult:
    matches: List[MatchResult] = field(default_factory=list)
    duplicates: List[DuplicateInfo] = field(default_factory=list)
    inserted: List[InsertedItem] = field(default_factory=list)
    total_source_rows: int = 0
    total_source_designations: int = 0


# ---------------------------------------------------------------------------
# Lecture des onglets
# ---------------------------------------------------------------------------

def read_source_rows(
    ws: Worksheet,
    header_row: int,
    col_designation: str,
    col_quantite: str,
    col_prix: str,
) -> List[SourceRow]:
    rows: List[SourceRow] = []
    col_d = column_index_from_string(col_designation)
    col_q = column_index_from_string(col_quantite)
    col_p = column_index_from_string(col_prix)
    for r in range(header_row + 1, ws.max_row + 1):
        raw = ws.cell(r, col_d).value
        norm = normalize(raw)
        if not norm:
            continue
        rows.append(
            SourceRow(
                row=r,
                designation_raw=str(raw),
                designation_norm=norm,
                quantite=ws.cell(r, col_q).value,
                prix=ws.cell(r, col_p).value,
            )
        )
    return rows


def read_target_index(
    ws: Worksheet,
    header_row: int,
    col_designation: str,
) -> Dict[str, List[int]]:
    """Indexe les lignes du DPGF par désignation normalisée (ordre conservé)."""

    index: Dict[str, List[int]] = {}
    col_d = column_index_from_string(col_designation)
    for r in range(header_row + 1, ws.max_row + 1):
        raw = ws.cell(r, col_d).value
        norm = normalize(raw)
        if not norm:
            continue
        index.setdefault(norm, []).append(r)
    return index


# ---------------------------------------------------------------------------
# Rapprochement
# ---------------------------------------------------------------------------

def reconcile(
    source_rows: List[SourceRow],
    target_index: Dict[str, List[int]],
    first_target_data_row: int,
) -> ReconciliationResult:
    result = ReconciliationResult()
    result.total_source_rows = len(source_rows)
    result.total_source_designations = len({r.designation_norm for r in source_rows})

    used_target_rows: set = set()
    last_assigned_row = first_target_data_row - 1

    for src in source_rows:
        candidates = [
            r for r in target_index.get(src.designation_norm, [])
            if r not in used_target_rows
        ]
        if not candidates:
            result.inserted.append(
                InsertedItem(source=src, anchor_old_row=last_assigned_row)
            )
            continue

        if len(candidates) == 1:
            chosen = candidates[0]
        else:
            forward = [c for c in candidates if c >= last_assigned_row]
            chosen = min(forward) if forward else min(candidates)
            result.duplicates.append(
                DuplicateInfo(
                    designation_norm=src.designation_norm,
                    designation_raw=src.designation_raw,
                    source_row=src.row,
                    candidate_rows=list(candidates),
                    chosen_row=chosen,
                    remark=(
                        "Choix de la ligne la plus proche (>= dernière ligne "
                        "rapprochée) pour respecter l'ordre du bordereau."
                        if forward
                        else "Aucune ligne candidate après la dernière ligne "
                        "rapprochée : choix de la première occurrence disponible."
                    ),
                )
            )

        used_target_rows.add(chosen)
        result.matches.append(MatchResult(source=src, target_row=chosen))
        last_assigned_row = chosen

    return result


# ---------------------------------------------------------------------------
# Construction du plan d'insertion final (numérotation finale des lignes)
# ---------------------------------------------------------------------------

def build_insertion_plan(
    inserted: List[InsertedItem],
    max_old_row: int,
) -> Tuple[Dict[int, int], Dict[int, List[InsertedItem]]]:
    """Retourne (old_to_new, inserts_after) et fixe ``item.final_row``.

    ``inserts_after[anchor]`` liste, dans l'ordre CLEVIA, les éléments à
    insérer immédiatement après la ligne DPGF ``anchor`` (0 = avant la
    première ligne de données).
    """

    inserts_after: Dict[int, List[InsertedItem]] = {}
    for item in inserted:
        inserts_after.setdefault(item.anchor_old_row, []).append(item)

    old_to_new: Dict[int, int] = {}
    final_row = 0

    def flush_inserts_at(anchor: int) -> None:
        nonlocal final_row
        for item in inserts_after.get(anchor, []):
            final_row += 1
            item.final_row = final_row

    flush_inserts_at(0)
    for old_row in range(1, max_old_row + 1):
        final_row += 1
        old_to_new[old_row] = final_row
        flush_inserts_at(old_row)

    return old_to_new, inserts_after


# ---------------------------------------------------------------------------
# Décalage (best effort) des références de lignes dans les formules
# ---------------------------------------------------------------------------

_CELL_REF_RE = re.compile(
    r"(?P<prefix>(?:'(?:[^']|'')+'|[A-Za-z_\u00C0-\u017F][A-Za-z0-9_.\u00C0-\u017F]*)!)?"
    r"(?P<abscol>\$?)(?P<col>[A-Z]{1,3})(?P<absrow>\$?)(?P<row>\d{1,7})"
)


def _split_outside_strings(formula: str) -> List[Tuple[str, bool]]:
    """Découpe une formule en segments (texte, dans_une_chaine)."""

    segments: List[Tuple[str, bool]] = []
    buf = []
    in_string = False
    i = 0
    n = len(formula)
    while i < n:
        ch = formula[i]
        if ch == '"':
            segments.append(("".join(buf), in_string))
            buf = [ch]
            in_string = not in_string
            i += 1
            continue
        buf.append(ch)
        i += 1
    if buf:
        segments.append(("".join(buf), in_string))
    return segments


def shift_formula_row_references(
    formula: str,
    current_sheet_name: str,
    target_sheet_name: str,
    old_to_new: Dict[int, int],
    max_old_row: int,
) -> str:
    """Décale les références de lignes d'une formule (best effort).

    Une référence est décalée si elle pointe implicitement vers la
    feuille courante (pas de préfixe et ``current_sheet_name`` ==
    ``target_sheet_name``) ou explicitement vers ``target_sheet_name``.
    Les références vers d'autres feuilles restent inchangées.
    """

    if not formula.startswith("="):
        return formula

    same_sheet_implicit = current_sheet_name.casefold() == target_sheet_name.casefold()

    def repl(match: "re.Match[str]") -> str:
        prefix = match.group("prefix") or ""
        row = int(match.group("row"))

        applies = False
        if prefix:
            sheet_ref = prefix[:-1].strip("'").replace("''", "'")
            if sheet_ref.casefold() == target_sheet_name.casefold():
                applies = True
        elif same_sheet_implicit:
            applies = True

        if not applies or row > max_old_row or row not in old_to_new:
            return match.group(0)

        new_row = old_to_new[row]
        if new_row == row:
            return match.group(0)
        return f"{prefix}{match.group('abscol')}{match.group('col')}{match.group('absrow')}{new_row}"

    out_parts = []
    for segment, in_string in _split_outside_strings(formula):
        if in_string or not segment:
            out_parts.append(segment)
        else:
            out_parts.append(_CELL_REF_RE.sub(repl, segment))
    return "".join(out_parts)


def shift_all_formulas(
    workbook,
    target_sheet_name: str,
    old_to_new: Dict[int, int],
    max_old_row: int,
) -> int:
    """Parcourt toutes les feuilles du classeur et décale les formules
    qui référencent des lignes du DPGF ayant bougé. Renvoie le nombre de
    formules modifiées."""

    changed = 0
    for ws in workbook.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == "f" and isinstance(cell.value, str):
                    new_formula = shift_formula_row_references(
                        cell.value, ws.title, target_sheet_name, old_to_new, max_old_row
                    )
                    if new_formula != cell.value:
                        cell.value = new_formula
                        changed += 1
    return changed


# ---------------------------------------------------------------------------
# Application des insertions et mises à jour sur la feuille DPGF
#
# Remarque de performance : pour des bordereaux de plusieurs milliers de
# lignes avec de nombreuses insertions, appeler ``Worksheet.insert_rows``
# une fois par ligne insérée est prohibitif (chaque appel réindexe
# l'intégralité des lignes situées après le point d'insertion, ce qui
# donne un coût quadratique). On reconstruit donc la feuille cible en un
# seul passage, dans une nouvelle feuille, puis on substitue l'ancienne
# feuille par la nouvelle -- coût linéaire par rapport au nombre total de
# lignes/colonnes.
# ---------------------------------------------------------------------------

def _copy_cell_style(src_cell, dst_cell) -> None:
    dst_cell.font = copy.copy(src_cell.font)
    dst_cell.border = copy.copy(src_cell.border)
    dst_cell.fill = copy.copy(src_cell.fill)
    dst_cell.number_format = src_cell.number_format
    dst_cell.alignment = copy.copy(src_cell.alignment)
    dst_cell.protection = copy.copy(src_cell.protection)


def _copy_row_dimension(ws_src: Worksheet, src_row: int, ws_dst: Worksheet, dst_row: int) -> None:
    if src_row not in ws_src.row_dimensions:
        return
    src_dim = ws_src.row_dimensions[src_row]
    dst_dim = ws_dst.row_dimensions[dst_row]
    dst_dim.height = src_dim.height
    dst_dim.hidden = src_dim.hidden
    dst_dim.outlineLevel = src_dim.outlineLevel
    dst_dim.collapsed = src_dim.collapsed


def _shift_range_ref(ref: str, sheet_name: str, old_to_new: Dict[int, int], max_old_row: int) -> str:
    """Décale les numéros de ligne d'une référence de plage type ``A1:R50``
    (utilisée pour les filtres, volets figés, zone d'impression...)."""

    if not ref:
        return ref
    shifted = shift_formula_row_references("=" + ref, sheet_name, sheet_name, old_to_new, max_old_row)
    return shifted[1:]


def rebuild_target_sheet(
    workbook,
    ws: Worksheet,
    matches: List[MatchResult],
    inserts_after: Dict[int, List[InsertedItem]],
    old_to_new: Dict[int, int],
    col_designation: str,
    col_quantite: str,
    col_prix: str,
    max_col: int,
    context_columns: Optional[List[str]] = None,
    target_header_row: int = 0,
    verbose: bool = False,
) -> Worksheet:
    col_d = column_index_from_string(col_designation)
    col_q = column_index_from_string(col_quantite)
    col_p = column_index_from_string(col_prix)
    context_cols = {
        column_index_from_string(c)
        for c in (context_columns or [])
        if column_index_from_string(c) not in (col_d, col_q, col_p)
    }

    max_old_row = ws.max_row
    original_title = ws.title
    original_index = workbook.sheetnames.index(original_title)

    matches_by_row: Dict[int, MatchResult] = {m.target_row: m for m in matches}
    total_final_rows = max(old_to_new.values(), default=0)
    for items in inserts_after.values():
        for item in items:
            total_final_rows = max(total_final_rows, item.final_row)

    new_to_old: Dict[int, int] = {v: k for k, v in old_to_new.items()}

    tmp_title = f"__tmp_{original_title}__"
    suffix = 1
    while tmp_title in workbook.sheetnames:
        tmp_title = f"__tmp_{original_title}_{suffix}__"
        suffix += 1
    new_ws: Worksheet = workbook.create_sheet(tmp_title, index=original_index + 1)

    red_font_cache: Dict[Tuple, Font] = {}
    red_fill = PatternFill(fill_type="solid", start_color=RED_FILL_COLOR, end_color=RED_FILL_COLOR)

    def get_red_font(base_font: Font) -> Font:
        key = (base_font.name, base_font.size, base_font.bold, base_font.italic)
        if key not in red_font_cache:
            red_font_cache[key] = Font(
                name=base_font.name,
                size=base_font.size,
                bold=base_font.bold,
                italic=base_font.italic,
                color=RED_FONT_COLOR,
            )
        return red_font_cache[key]

    def write_old_row(old_row: int, dst_row: int) -> None:
        match = matches_by_row.get(old_row)
        for col in range(1, max_col + 1):
            src_cell = ws.cell(old_row, col)
            dst_cell = new_ws.cell(dst_row, col)
            dst_cell.value = src_cell.value
            _copy_cell_style(src_cell, dst_cell)
            if match is not None and col in context_cols:
                match.context_values[get_column_letter(col)] = src_cell.value
        if match is not None:
            new_ws.cell(dst_row, col_q).value = match.source.quantite
            new_ws.cell(dst_row, col_p).value = match.source.prix
        _copy_row_dimension(ws, old_row, new_ws, dst_row)

    def style_template_for(final_row: int):
        """Retourne (feuille_source, ligne_source) à utiliser comme modèle
        de style/formules pour la ligne insérée à ``final_row``."""

        candidate = final_row - 1
        if candidate >= 1:
            if candidate in new_to_old:
                old_candidate = new_to_old[candidate]
                # La ligne d'en-tête ne contient généralement aucune valeur
                # de contexte (F/G/H/I...) : mieux vaut chercher la
                # prochaine ligne de données réelle que d'en hériter des
                # colonnes vides.
                if old_candidate > target_header_row:
                    return ws, old_candidate
            else:
                return new_ws, candidate
        candidate = final_row + 1
        while candidate <= total_final_rows:
            if candidate in new_to_old:
                return ws, new_to_old[candidate]
            candidate += 1
        return None, None

    def write_new_row(item: InsertedItem) -> None:
        final_row = item.final_row
        tmpl_ws, tmpl_row = style_template_for(final_row)

        # Si le modèle vient de l'ancienne feuille, sa formule a déjà été
        # réécrite (passe ``shift_all_formulas``) pour rester cohérente à
        # sa *nouvelle* position (old_to_new[tmpl_row]) : c'est donc cette
        # position, et non tmpl_row lui-même, qu'il faut donner à
        # ``Translator`` comme origine pour obtenir un décalage correct.
        if tmpl_ws is ws and tmpl_row is not None:
            tmpl_origin_row = old_to_new.get(tmpl_row, tmpl_row)
        else:
            tmpl_origin_row = tmpl_row

        for col in range(1, max_col + 1):
            dst_cell = new_ws.cell(final_row, col)
            if tmpl_ws is not None:
                tmpl_cell = tmpl_ws.cell(tmpl_row, col)
                _copy_cell_style(tmpl_cell, dst_cell)
                if tmpl_cell.data_type == "f" and col not in (col_d, col_q, col_p):
                    try:
                        origin_coord = f"{get_column_letter(col)}{tmpl_origin_row}"
                        translated = Translator(
                            tmpl_cell.value, origin=origin_coord
                        ).translate_formula(dst_cell.coordinate)
                        dst_cell.value = translated
                    except Exception:
                        pass
                elif col in context_cols and tmpl_cell.data_type != "f":
                    # Colonne de contexte (unité, lot, chapitre...) : on
                    # recopie la valeur telle quelle depuis la ligne voisine,
                    # pour rester cohérent et permettre la comparaison.
                    dst_cell.value = tmpl_cell.value
                    item.context_values[get_column_letter(col)] = tmpl_cell.value

        new_ws.cell(final_row, col_d).value = item.source.designation_raw
        new_ws.cell(final_row, col_q).value = item.source.quantite
        new_ws.cell(final_row, col_p).value = item.source.prix

        if tmpl_ws is not None:
            _copy_row_dimension(tmpl_ws, tmpl_row, new_ws, final_row)

        for col in range(1, max_col + 1):
            cell = new_ws.cell(final_row, col)
            cell.font = get_red_font(cell.font)
            cell.fill = red_fill

    progress_every = 2000

    def flush_inserts_at(anchor: int) -> None:
        for item in inserts_after.get(anchor, []):
            write_new_row(item)

    flush_inserts_at(0)
    for old_row in range(1, max_old_row + 1):
        write_old_row(old_row, old_to_new[old_row])
        flush_inserts_at(old_row)
        if verbose and old_row % progress_every == 0:
            print(f"  ... {old_row}/{max_old_row} lignes DPGF traitées")

    # --- Métadonnées de feuille (largeurs de colonnes, volets figés,
    #     filtres, mise en page, regroupements de colonnes) ---
    for col_letter, dim in ws.column_dimensions.items():
        new_dim = new_ws.column_dimensions[col_letter]
        new_dim.width = dim.width
        new_dim.hidden = dim.hidden
        new_dim.outlineLevel = dim.outlineLevel
        new_dim.collapsed = dim.collapsed
        new_dim.bestFit = dim.bestFit

    new_ws.sheet_format = copy.copy(ws.sheet_format)
    new_ws.sheet_properties = copy.copy(ws.sheet_properties)
    new_ws.page_setup = copy.copy(ws.page_setup)
    new_ws.page_margins = copy.copy(ws.page_margins)
    new_ws.print_options = copy.copy(ws.print_options)
    new_ws.sheet_view.showGridLines = ws.sheet_view.showGridLines
    new_ws.sheet_view.zoomScale = ws.sheet_view.zoomScale

    if ws.freeze_panes:
        new_ws.freeze_panes = _shift_range_ref(ws.freeze_panes, original_title, old_to_new, max_old_row)

    if ws.auto_filter and ws.auto_filter.ref:
        new_ws.auto_filter.ref = _shift_range_ref(ws.auto_filter.ref, original_title, old_to_new, max_old_row)

    for merged_range in list(ws.merged_cells.ranges):
        new_min_row = old_to_new.get(merged_range.min_row, merged_range.min_row)
        new_max_row = old_to_new.get(merged_range.max_row, merged_range.max_row)
        new_ws.merge_cells(
            start_row=new_min_row,
            start_column=merged_range.min_col,
            end_row=new_max_row,
            end_column=merged_range.max_col,
        )

    # Substitution de l'ancienne feuille par la nouvelle, au même
    # emplacement dans le classeur.
    del workbook[original_title]
    new_ws.title = original_title
    return new_ws


# ---------------------------------------------------------------------------
# Onglet Rapport_Ecarts
# ---------------------------------------------------------------------------

def write_report_sheet(
    workbook,
    result: ReconciliationResult,
    report_sheet_name: str,
    source_sheet_name: str,
    target_sheet_name: str,
    context_columns: Optional[List[str]] = None,
) -> None:
    context_columns = context_columns or []

    if report_sheet_name in workbook.sheetnames:
        del workbook[report_sheet_name]
    ws = workbook.create_sheet(report_sheet_name)

    bold = Font(bold=True)
    header_fill = PatternFill(fill_type="solid", start_color=REPORT_HEADER_FILL, end_color=REPORT_HEADER_FILL)

    ws["A1"] = "Rapport d'écarts - Rapprochement CLEVIA -> DPGF"
    ws["A1"].font = Font(bold=True, size=14)
    ws["A2"] = f"Généré le {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}"
    ws["A3"] = f"Source : onglet {source_sheet_name} | Cible : onglet {target_sheet_name}"

    r = 5
    stats = [
        ("Nombre total de lignes analysées (CLEVIA)", result.total_source_rows),
        ("Nombre total de désignations distinctes (CLEVIA)", result.total_source_designations),
        ("Nombre de lignes DPGF mises à jour", len(result.matches)),
        ("Nombre de lignes ajoutées dans DPGF", len(result.inserted)),
        ("Nombre de désignations non retrouvées dans DPGF", len(result.inserted)),
        ("Nombre de doublons de désignation détectés", len(result.duplicates)),
    ]
    ws.cell(r, 1, "Indicateur").font = bold
    ws.cell(r, 2, "Valeur").font = bold
    ws.cell(r, 1).fill = header_fill
    ws.cell(r, 2).fill = header_fill
    r += 1
    for label, value in stats:
        ws.cell(r, 1, label)
        ws.cell(r, 2, value)
        r += 1

    def write_table(title, headers, rows_iter):
        nonlocal r
        r += 2
        ws.cell(r, 1, title).font = Font(bold=True, size=12)
        r += 1
        for c, h in enumerate(headers, start=1):
            cell = ws.cell(r, c, h)
            cell.font = bold
            cell.fill = header_fill
        r += 1
        for row_values in rows_iter:
            for c, v in enumerate(row_values, start=1):
                ws.cell(r, c, v)
            r += 1

    context_headers = [f"DPGF colonne {c} (contexte)" for c in context_columns]

    def updated_rows():
        for m in sorted(result.matches, key=lambda x: x.target_row):
            row = [
                m.source.row,
                m.source.designation_raw,
                m.source.quantite,
                m.source.prix,
                m.target_row,
            ]
            row.extend(m.context_values.get(c) for c in context_columns)
            yield row

    def inserted_rows():
        for item in sorted(result.inserted, key=lambda it: it.final_row):
            row = [
                item.source.row,
                item.source.designation_raw,
                item.source.quantite,
                item.source.prix,
                item.final_row,
            ]
            row.extend(item.context_values.get(c) for c in context_columns)
            yield row

    write_table(
        "Lignes mises à jour dans DPGF",
        ["Ligne CLEVIA", "Désignation", "Quantité", "Prix unitaire", "Ligne DPGF"] + context_headers,
        updated_rows(),
    )

    write_table(
        "Lignes ajoutées dans DPGF",
        ["Ligne CLEVIA", "Désignation", "Quantité", "Prix unitaire", "Ligne DPGF insérée"] + context_headers,
        inserted_rows(),
    )

    write_table(
        "Doublons de désignation détectés",
        ["Désignation", "Ligne CLEVIA source", "Lignes DPGF candidates", "Ligne DPGF retenue", "Justification"],
        (
            [
                dup.designation_raw,
                dup.source_row,
                ", ".join(str(x) for x in dup.candidate_rows),
                dup.chosen_row,
                dup.remark,
            ]
            for dup in result.duplicates
        ),
    )

    widths = [16, 55, 12, 14, 16] + [22] * len(context_columns)
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------

def run_reconciliation(
    input_path: str,
    output_path: str,
    source_sheet: str = DEFAULT_SOURCE_SHEET,
    target_sheet: str = DEFAULT_TARGET_SHEET,
    source_header_row: int = 1,
    target_header_row: int = 1,
    source_col_designation: str = DEFAULT_SOURCE_COL_DESIGNATION,
    source_col_quantite: str = DEFAULT_SOURCE_COL_QUANTITE,
    source_col_prix: str = DEFAULT_SOURCE_COL_PRIX,
    target_col_designation: str = DEFAULT_TARGET_COL_DESIGNATION,
    target_col_quantite: str = DEFAULT_TARGET_COL_QUANTITE,
    target_col_prix: str = DEFAULT_TARGET_COL_PRIX,
    report_sheet: str = DEFAULT_REPORT_SHEET,
    context_columns: Optional[List[str]] = None,
    verbose: bool = True,
) -> ReconciliationResult:
    context_columns = list(DEFAULT_CONTEXT_COLUMNS) if context_columns is None else list(context_columns)
    if verbose:
        print(f"Lecture du classeur : {input_path}")
    wb = load_workbook(input_path, data_only=False)

    if source_sheet not in wb.sheetnames:
        raise ValueError(f"Onglet source introuvable : {source_sheet!r} (onglets disponibles : {wb.sheetnames})")
    if target_sheet not in wb.sheetnames:
        raise ValueError(f"Onglet cible introuvable : {target_sheet!r} (onglets disponibles : {wb.sheetnames})")

    ws_source = wb[source_sheet]
    ws_target = wb[target_sheet]

    if verbose:
        print(f"Lecture de l'onglet source {source_sheet} ({ws_source.max_row} lignes max)...")
    source_rows = read_source_rows(
        ws_source, source_header_row, source_col_designation, source_col_quantite, source_col_prix
    )
    if verbose:
        print(f"  -> {len(source_rows)} désignations lues dans {source_sheet}.")

    if verbose:
        print(f"Indexation de l'onglet cible {target_sheet} ({ws_target.max_row} lignes max)...")
    target_index = read_target_index(ws_target, target_header_row, target_col_designation)

    if verbose:
        print("Rapprochement en cours...")
    result = reconcile(source_rows, target_index, target_header_row + 1)
    if verbose:
        print(
            f"  -> {len(result.matches)} lignes mises à jour, "
            f"{len(result.inserted)} lignes à insérer, "
            f"{len(result.duplicates)} doublons détectés."
        )

    max_old_row = ws_target.max_row
    max_col = ws_target.max_column
    if context_columns:
        max_col = max([max_col] + [column_index_from_string(c) for c in context_columns])
    old_to_new, inserts_after = build_insertion_plan(result.inserted, max_old_row)

    if verbose:
        print("Décalage préalable des formules existantes du DPGF...")
    changed = shift_all_formulas(wb, target_sheet, old_to_new, max_old_row)
    if verbose:
        print(f"  -> {changed} formule(s) ajustée(s).")

    if verbose:
        print("Reconstruction de la feuille DPGF (insertions + mises à jour)...")
    rebuild_target_sheet(
        wb,
        ws_target,
        result.matches,
        inserts_after,
        old_to_new,
        target_col_designation,
        target_col_quantite,
        target_col_prix,
        max_col,
        context_columns=context_columns,
        target_header_row=target_header_row,
        verbose=verbose,
    )

    if verbose:
        print(f"Génération de l'onglet {report_sheet}...")
    write_report_sheet(wb, result, report_sheet, source_sheet, target_sheet, context_columns=context_columns)

    if verbose:
        print(f"Enregistrement du fichier final : {output_path}")
    wb.save(output_path)

    if verbose:
        print("Terminé.")
    return result


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Rapprochement automatisé entre les onglets CLEVIA (source) et "
            "DPGF (cible) d'un classeur Excel, avec génération d'un rapport "
            "d'écarts."
        )
    )
    parser.add_argument("input", help="Chemin du classeur Excel d'entrée (.xlsx)")
    parser.add_argument(
        "-o", "--output", default=DEFAULT_OUTPUT_FILENAME,
        help=f"Chemin du fichier de sortie (défaut : {DEFAULT_OUTPUT_FILENAME})",
    )
    parser.add_argument("--source-sheet", default=DEFAULT_SOURCE_SHEET)
    parser.add_argument("--target-sheet", default=DEFAULT_TARGET_SHEET)
    parser.add_argument("--source-header-row", type=int, default=1)
    parser.add_argument("--target-header-row", type=int, default=1)
    parser.add_argument("--source-col-designation", default=DEFAULT_SOURCE_COL_DESIGNATION)
    parser.add_argument("--source-col-quantite", default=DEFAULT_SOURCE_COL_QUANTITE)
    parser.add_argument("--source-col-prix", default=DEFAULT_SOURCE_COL_PRIX)
    parser.add_argument("--target-col-designation", default=DEFAULT_TARGET_COL_DESIGNATION)
    parser.add_argument("--target-col-quantite", default=DEFAULT_TARGET_COL_QUANTITE)
    parser.add_argument("--target-col-prix", default=DEFAULT_TARGET_COL_PRIX)
    parser.add_argument("--report-sheet", default=DEFAULT_REPORT_SHEET)
    parser.add_argument(
        "--context-columns",
        default=",".join(DEFAULT_CONTEXT_COLUMNS),
        help=(
            "Colonnes DPGF supplémentaires (unité, lot, chapitre, code "
            "article...) à recopier depuis la ligne voisine sur chaque "
            "ligne insérée, et à afficher dans le rapport pour permettre "
            f"la comparaison. Liste séparée par des virgules (défaut : "
            f"{','.join(DEFAULT_CONTEXT_COLUMNS)}). Laisser vide (\"\") pour désactiver."
        ),
    )
    parser.add_argument("-q", "--quiet", action="store_true", help="Désactive les messages de progression")
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    try:
        run_reconciliation(
            input_path=args.input,
            output_path=args.output,
            source_sheet=args.source_sheet,
            target_sheet=args.target_sheet,
            source_header_row=args.source_header_row,
            target_header_row=args.target_header_row,
            source_col_designation=args.source_col_designation,
            source_col_quantite=args.source_col_quantite,
            source_col_prix=args.source_col_prix,
            target_col_designation=args.target_col_designation,
            target_col_quantite=args.target_col_quantite,
            target_col_prix=args.target_col_prix,
            report_sheet=args.report_sheet,
            context_columns=[c.strip().upper() for c in args.context_columns.split(",") if c.strip()],
            verbose=not args.quiet,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Erreur : {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
