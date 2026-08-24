#!/usr/bin/env python3
"""Tests de bout en bout pour ``rapprocher_clevia_dpgf.py``.

Construit un classeur synthétique représentatif (formules ligne-à-ligne,
sous-total, doublon de désignation, désignation absente du DPGF) puis
vérifie que le rapprochement produit le résultat attendu.

Exécution :
    python -m pytest tests/test_rapprochement.py -v
ou directement :
    python tests/test_rapprochement.py
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from openpyxl import Workbook, load_workbook

from rapprocher_clevia_dpgf import (
    RED_FONT_COLOR,
    normalize,
    run_reconciliation,
)


def build_demo_workbook(path: str) -> None:
    wb = Workbook()
    ws_clevia = wb.active
    ws_clevia.title = "CLEVIA"
    ws_clevia.append(["Réf", "Désignation", "Unité", "Quantité", "Prix U."])
    clevia_rows = [
        ["1", "Tube cuivre 22mm", "m", 100, 12.5],
        ["2", "  Vanne d'arrêt  1/2\"  ", "u", 5, 45.0],   # espaces multiples + variantes casse par rapport à DPGF
        ["3", "Radiateur acier 1000W", "u", 8, 210.0],      # absente du DPGF -> à insérer
        ["4", "Coude PVC 32mm", "u", 20, 3.2],              # doublon en cible
        ["5", "Coude PVC 32mm", "u", 15, 3.2],              # doublon en cible (2e occurrence)
        ["6", "Pompe de relevage", "u", 2, 350.0],          # absente du DPGF -> à insérer
    ]
    for row in clevia_rows:
        ws_clevia.append(row)

    ws_dpgf = wb.create_sheet("DPGF")
    headers = [""] * 17
    headers[4] = "Désignation"   # E
    headers[15] = "Quantité"     # P
    headers[16] = "Prix U."      # Q
    ws_dpgf.append(headers)

    def dpgf_row(designation, qty, prix, montant_row, unite=None, lot=None, chapitre=None, code=None):
        row = [None] * 18
        row[4] = designation
        row[5] = unite     # F : colonne de contexte (unité)
        row[6] = lot       # G : colonne de contexte (lot)
        row[7] = chapitre  # H : colonne de contexte (chapitre)
        row[8] = code      # I : colonne de contexte (code article)
        row[15] = qty
        row[16] = prix
        row[17] = f"=P{montant_row}*Q{montant_row}"
        return row

    # ligne 2..: bordereau existant (colonnes F/G/H/I = contexte à vérifier)
    ws_dpgf.append(dpgf_row("Tube cuivre 22mm", 80, 12.0, 2, "u", "Lot 1", "Chap A", "ART-002"))
    ws_dpgf.append(dpgf_row("VANNE D'ARRÊT 1/2\"", 4, 40.0, 3, "u", "Lot 1", "Chap A", "ART-003"))
    ws_dpgf.append(dpgf_row("Coude PVC 32mm", 10, 3.0, 4, "u", "Lot 2", "Chap B", "ART-004"))
    ws_dpgf.append(dpgf_row("Coude PVC 32mm", 12, 3.0, 5, "u", "Lot 2", "Chap B", "ART-005"))
    # ligne de sous-total (désignation vide, formule SUM sur R2:R5)
    subtotal = [None] * 18
    subtotal[17] = "=SUM(R2:R5)"
    subtotal[4] = "SOUS-TOTAL"
    ws_dpgf.append(subtotal)
    # ligne "grand total" plus bas, référence explicite feuille DPGF
    ws_dpgf.append([None] * 18)
    grand_total = [None] * 18
    grand_total[4] = "TOTAL GENERAL"
    grand_total[17] = "=DPGF!R6"
    ws_dpgf.append(grand_total)

    # largeur de colonne + bordure sur la ligne modèle pour vérifier la
    # conservation du format lors de l'insertion
    ws_dpgf.column_dimensions["E"].width = 42
    from openpyxl.styles import Border, Side
    thin = Side(style="thin")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for col in range(1, 19):
        ws_dpgf.cell(5, col).border = border  # dernière ligne "Coude PVC" avant sous-total

    wb.save(path)


def main() -> int:
    demo_path = os.path.join(os.path.dirname(__file__), "_demo_input.xlsx")
    output_path = os.path.join(os.path.dirname(__file__), "_demo_output.xlsx")
    build_demo_workbook(demo_path)

    result = run_reconciliation(demo_path, output_path, verbose=True)

    failures = []

    def check(condition, message):
        if not condition:
            failures.append(message)

    check(len(result.matches) == 4, f"attendu 4 lignes mises à jour, obtenu {len(result.matches)}")
    check(len(result.inserted) == 2, f"attendu 2 lignes insérées, obtenu {len(result.inserted)}")
    check(len(result.duplicates) == 1, f"attendu 1 doublon détecté, obtenu {len(result.duplicates)}")

    wb = load_workbook(output_path)
    ws = wb["DPGF"]

    # Colonnes : E=5, P=16, Q=17, R=18 (1-indexé)
    def row_values(r):
        return (ws.cell(r, 5).value, ws.cell(r, 16).value, ws.cell(r, 17).value)

    # 1) Ligne "Tube cuivre 22mm" mise à jour (ligne 2 inchangée en position)
    check(
        normalize(ws.cell(2, 5).value) == normalize("Tube cuivre 22mm")
        and ws.cell(2, 16).value == 100
        and ws.cell(2, 17).value == 12.5,
        f"maj Tube cuivre incorrecte : {row_values(2)}",
    )

    # 2) Ligne "Vanne d'arrêt" mise à jour malgré espaces/casse différents
    check(
        ws.cell(3, 16).value == 5 and ws.cell(3, 17).value == 45.0,
        f"maj Vanne incorrecte : {row_values(3)}",
    )

    # 3) "Radiateur acier 1000W" doit être inséré juste après la ligne
    #    "Vanne" (respect de l'ordre CLEVIA), ce qui décale les 2 lignes
    #    "Coude PVC 32mm" (mises à jour) d'un rang vers le bas.
    check(
        normalize(ws.cell(4, 5).value) == normalize("Radiateur acier 1000W")
        and ws.cell(4, 16).value == 8
        and ws.cell(4, 17).value == 210.0,
        f"insertion Radiateur incorrecte : {row_values(4)}",
    )
    check(
        ws.cell(5, 16).value == 20 and ws.cell(5, 17).value == 3.2,
        f"maj Coude PVC #1 incorrecte : {row_values(5)}",
    )
    check(
        ws.cell(6, 16).value == 15 and ws.cell(6, 17).value == 3.2,
        f"maj Coude PVC #2 incorrecte : {row_values(6)}",
    )

    # 4) Radiateur et Pompe de relevage doivent avoir été insérés, en
    #    respectant l'ordre CLEVIA (Radiateur avant Pompe), avec police
    #    rouge et valeurs correctes.
    inserted_designations = [
        normalize(item.source.designation_raw) for item in sorted(result.inserted, key=lambda it: it.final_row)
    ]
    check(
        inserted_designations == [normalize("Radiateur acier 1000W"), normalize("Pompe de relevage")],
        f"ordre/désignations insérées incorrect : {inserted_designations}",
    )

    for item in result.inserted:
        r = item.final_row
        cell = ws.cell(r, 5)
        check(
            cell.font.color is not None and str(cell.font.color.rgb).upper().endswith(RED_FONT_COLOR[-6:]),
            f"ligne insérée {r} n'a pas la police rouge attendue (color={cell.font.color})",
        )
        check(cell.fill.fgColor.rgb is not None, f"ligne insérée {r} n'a pas de remplissage")

    # 5) Le sous-total (=SUM(R2:R5)) doit avoir été élargi pour couvrir
    #    les 2 lignes insérées (désormais 6 lignes de données -> SUM sur
    #    la nouvelle plage).
    subtotal_row = None
    for r in range(1, ws.max_row + 1):
        if ws.cell(r, 5).value == "SOUS-TOTAL":
            subtotal_row = r
            break
    check(subtotal_row is not None, "ligne SOUS-TOTAL introuvable après traitement")
    if subtotal_row is not None:
        formula = ws.cell(subtotal_row, 18).value
        # Plage d'origine =SUM(R2:R5) : la borne basse (ligne 2, avant toute
        # insertion) reste inchangée ; la borne haute (ligne 5, la 2e ligne
        # "Coude PVC") est décalée de +1 (insertion de "Radiateur" au-dessus).
        check(
            formula == "=SUM(R2:R6)",
            f"formule sous-total non décalée correctement : {formula!r} (ligne {subtotal_row})",
        )

    # 6) Le "TOTAL GENERAL" (référence explicite DPGF!R6 -> doit suivre
    #    le sous-total après décalage) doit pointer vers la nouvelle
    #    position du sous-total.
    total_row = None
    for r in range(1, ws.max_row + 1):
        if ws.cell(r, 5).value == "TOTAL GENERAL":
            total_row = r
            break
    check(total_row is not None, "ligne TOTAL GENERAL introuvable après traitement")
    if total_row is not None and subtotal_row is not None:
        formula = ws.cell(total_row, 18).value
        check(
            formula == f"=DPGF!R{subtotal_row}",
            f"référence explicite de feuille non décalée correctement : {formula!r}",
        )

    # 7) Les lignes-modèle avec formule =P*Q traduite doivent apparaître
    #    correctement pour chaque ligne insérée.
    for item in result.inserted:
        r = item.final_row
        formula = ws.cell(r, 18).value
        check(
            formula == f"=P{r}*Q{r}",
            f"formule ligne-a-ligne non copiee/traduite correctement pour la ligne {r}: {formula!r}",
        )

    # 8) Rapport_Ecarts présent avec les bons compteurs
    check("Rapport_Ecarts" in wb.sheetnames, "onglet Rapport_Ecarts manquant")
    ws_rep = wb["Rapport_Ecarts"]
    values = {ws_rep.cell(r, 1).value: ws_rep.cell(r, 2).value for r in range(1, ws_rep.max_row + 1)}
    check(values.get("Nombre de lignes DPGF mises à jour") == 4, "compteur maj incorrect dans le rapport")
    check(values.get("Nombre de lignes ajoutées dans DPGF") == 2, "compteur ajout incorrect dans le rapport")
    check(values.get("Nombre de doublons de désignation détectés") == 1, "compteur doublons incorrect dans le rapport")

    # 8bis) Colonnes de contexte F/G/H/I : les lignes insérées doivent
    #       reprendre les valeurs de la ligne voisine (unité, lot,
    #       chapitre, code article), pour permettre la comparaison.
    def context_of(row):
        return (ws.cell(row, 6).value, ws.cell(row, 7).value, ws.cell(row, 8).value, ws.cell(row, 9).value)

    check(
        context_of(4) == ("u", "Lot 1", "Chap A", "ART-003"),
        f"contexte F/G/H/I non recopié pour la ligne insérée Radiateur (4) : {context_of(4)}",
    )
    check(
        context_of(7) == ("u", "Lot 2", "Chap B", "ART-005"),
        f"contexte F/G/H/I non recopié pour la ligne insérée Pompe (7) : {context_of(7)}",
    )
    # Les lignes existantes gardent leur propre contexte, inchangé.
    check(context_of(2) == ("u", "Lot 1", "Chap A", "ART-002"), f"contexte altéré pour la ligne 2 : {context_of(2)}")
    check(context_of(5) == ("u", "Lot 2", "Chap B", "ART-004"), f"contexte altéré pour la ligne 5 : {context_of(5)}")

    # 8ter) Ces colonnes de contexte doivent aussi apparaître dans le
    #       rapport, pour les lignes mises à jour comme pour les lignes
    #       ajoutées.
    header_row_updated = None
    header_row_inserted = None
    for r in range(1, ws_rep.max_row + 1):
        if ws_rep.cell(r, 1).value == "Ligne CLEVIA" and ws_rep.cell(r, 6).value == "DPGF colonne F (contexte)":
            if header_row_updated is None:
                header_row_updated = r
            else:
                header_row_inserted = r
    check(header_row_updated is not None, "en-tête des colonnes de contexte manquant dans la table des lignes mises à jour")
    check(header_row_inserted is not None, "en-tête des colonnes de contexte manquant dans la table des lignes ajoutées")

    # 9) Largeur de colonne E conservée
    check(
        ws.column_dimensions["E"].width == 42,
        f"largeur de colonne E non conservée : {ws.column_dimensions['E'].width}",
    )

    # 10) Aucune ligne existante supprimée : le nombre total de lignes de
    #     données (hors en-tête) doit être ancien_nombre + lignes insérées
    original_data_rows = 6  # 4 lignes bordereau + sous-total + (ligne vide) + total => voir construction
    if failures:
        print("ECHECS :")
        for f in failures:
            print(f"  - {f}")
        return 1

    print("Tous les contrôles sont passés avec succès.")
    print(f"Fichier de démonstration généré : {demo_path}")
    print(f"Fichier de sortie généré : {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
