"""Genere des fichiers Excel d'exemple (DPGF de reference + offres entreprises)
pour tester l'application (lot CVC/Plomberie).

Usage:
    python3 generate_samples.py [--rows 1000]
"""
from __future__ import annotations

import argparse
import random

import openpyxl
from openpyxl.styles import Font

random.seed(42)

CHAPTERS = [
    ("CVC", ["Production de chaleur", "Distribution hydraulique", "Ventilation", "Regulation"]),
    ("PLOMBERIE", ["Alimentation eau froide", "Alimentation eau chaude", "Evacuation EU/EV", "Appareils sanitaires"]),
    ("CFO", ["Tableaux electriques", "Distribution courants forts", "Eclairage"]),
]

DESIGNATIONS = [
    ("Fourniture et pose d'une PAC air/eau Daikin Altherma {p} kW", "u", (1, 3)),
    ("Fourniture et pose d'un ballon tampon {p} L isole", "u", (1, 4)),
    ("Fourniture et pose d'une chaudiere gaz condensation {p} kW", "u", (1, 2)),
    ("Reseau de distribution en cuivre diametre {d} mm calorifuge", "ml", (10, 200)),
    ("Fourniture et pose d'un radiateur acier {p} kW", "u", (1, 20)),
    ("Fourniture et pose d'une centrale de traitement d'air {p} m3/h", "u", (1, 3)),
    ("Gaine de ventilation galvanisee diametre {d} mm", "ml", (5, 150)),
    ("Fourniture et pose d'une bouche d'extraction diametre {d} mm", "u", (5, 60)),
    ("Fourniture et pose d'un evier inox une cuve", "u", (1, 30)),
    ("Fourniture et pose d'un WC suspendu avec bati support", "u", (1, 40)),
    ("Fourniture et pose d'un lavabo ceramique blanc", "u", (1, 40)),
    ("Reseau alimentation eau chaude sanitaire PER diametre {d} mm", "ml", (10, 300)),
    ("Fourniture et pose d'une vanne d'arret laiton diametre {d} mm", "u", (2, 50)),
    ("Fourniture et pose d'un tableau electrique divisionnaire {p} A", "u", (1, 5)),
    ("Fourniture et pose de luminaire LED encastre 600x600", "u", (5, 100)),
    ("Cablage courants forts section {d} mm2", "ml", (20, 400)),
    ("Fourniture et pose d'une pompe de circulation Grundfos {p} kW", "u", (1, 4)),
    ("Calorifuge laine de roche epaisseur {d} mm", "m2", (5, 120)),
]

BRANDS_ALT = {
    "Daikin Altherma": ("Mitsubishi Ecodan", "Viessmann Vitocal"),
    "Grundfos": ("Wilo", "Salmson"),
}


def make_dpgf_rows(n_rows: int):
    rows = []
    row_idx = 1
    for lot, subchaps in CHAPTERS:
        n_per_lot = n_rows // (len(CHAPTERS) * len(subchaps))
        for sous in subchaps:
            for _ in range(max(1, n_per_lot)):
                tmpl, unit, (lo, hi) = random.choice(DESIGNATIONS)
                val = random.randint(lo, hi)
                desig = tmpl.format(p=val, d=val * 10)
                qty = round(random.uniform(1, 50), 1) if unit != "u" else random.randint(1, 20)
                pu = round(random.uniform(50, 5000), 2)
                rows.append(
                    {
                        "ref": f"{lot[:3]}-{row_idx:04d}",
                        "lot": lot,
                        "sous": sous,
                        "desig": desig,
                        "unit": unit,
                        "qty": qty,
                        "pu": pu,
                        "pt": round(qty * pu, 2),
                    }
                )
                row_idx += 1
    return rows


def perturb_designation(desig: str) -> str:
    for brand, alts in BRANDS_ALT.items():
        if brand.lower() in desig.lower():
            return desig.replace(brand, random.choice(alts))
    words = desig.split()
    if len(words) > 4 and random.random() < 0.3:
        random.shuffle(words[2:5])
        return " ".join(words)
    return desig


def build_dpgf_workbook(rows: list[dict], path: str) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "DPGF"
    headers = ["Reference", "Chapitre", "Sous-chapitre", "Designation", "Unite", "Quantite", "Prix unitaire", "Prix total"]
    ws.append(headers)
    for c in range(1, len(headers) + 1):
        ws.cell(row=1, column=c).font = Font(bold=True)
    for r in rows:
        ws.append([r["ref"], r["lot"], r["sous"], r["desig"], r["unit"], r["qty"], r["pu"], r["pt"]])
    wb.save(path)


def build_offer_workbook(dpgf_rows: list[dict], path: str, company: str, *, missing_ratio=0.03, extra_ratio=0.02, price_variation=0.15, reformulation_ratio=0.4) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Offre"
    headers = ["N", "Lot", "Sous-lot", "Libelle", "Unite", "Qte", "PU HT", "Total HT"]
    ws.append(headers)
    for c in range(1, len(headers) + 1):
        ws.cell(row=1, column=c).font = Font(bold=True)

    kept_rows = [r for r in dpgf_rows if random.random() > missing_ratio]
    for r in kept_rows:
        desig = r["desig"]
        if random.random() < reformulation_ratio:
            desig = perturb_designation(desig)
        qty = r["qty"]
        if random.random() < 0.1:
            qty = round(qty * random.uniform(0.8, 1.2), 1)
        pu = round(r["pu"] * random.uniform(1 - price_variation, 1 + price_variation), 2)
        pt = round(qty * pu, 2)
        ws.append([r["ref"], r["lot"], r["sous"], desig, r["unit"], qty, pu, pt])

    n_extra = max(1, int(len(dpgf_rows) * extra_ratio))
    for i in range(n_extra):
        tmpl, unit, (lo, hi) = random.choice(DESIGNATIONS)
        val = random.randint(lo, hi)
        desig = "Prestation complementaire : " + tmpl.format(p=val, d=val * 10)
        qty = random.randint(1, 10)
        pu = round(random.uniform(50, 2000), 2)
        ws.append([f"HD-{i:03d}", random.choice(CHAPTERS)[0], "Hors DPGF", desig, unit, qty, pu, round(qty * pu, 2)])

    wb.save(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--rows", type=int, default=600)
    parser.add_argument("--out", default=".")
    args = parser.parse_args()

    rows = make_dpgf_rows(args.rows)
    build_dpgf_workbook(rows, f"{args.out}/DPGF_reference.xlsx")
    build_offer_workbook(rows, f"{args.out}/Offre_EntrepriseA.xlsx", "Entreprise A", missing_ratio=0.02, extra_ratio=0.02, price_variation=0.10)
    build_offer_workbook(rows, f"{args.out}/Offre_EntrepriseB.xlsx", "Entreprise B", missing_ratio=0.05, extra_ratio=0.03, price_variation=0.20)
    build_offer_workbook(rows, f"{args.out}/Offre_EntrepriseC.xlsx", "Entreprise C", missing_ratio=0.08, extra_ratio=0.01, price_variation=0.30)
    print(f"Genere {len(rows)} lignes DPGF + 3 offres dans {args.out}")


if __name__ == "__main__":
    main()
