"""Test bout-en-bout (fume) via l'API HTTP : cree un projet, importe une DPGF
et des offres, lance le rapprochement, verifie le tableau de comparaison, le
dashboard, les actions de validation et l'export Excel.

Usage: python3 e2e_smoke_test.py [base_url] [sample_dir]
"""
from __future__ import annotations

import sys
import time

import requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
SAMPLE_DIR = sys.argv[2] if len(sys.argv) > 2 else "../../sample_data"


def check(cond, msg):
    if not cond:
        raise AssertionError(f"ECHEC: {msg}")
    print(f"OK: {msg}")


def main():
    r = requests.post(f"{BASE}/api/projects", json={"name": "Test Lot CVC/PLB", "domain": "CVC"})
    r.raise_for_status()
    project = r.json()
    pid = project["id"]
    check(pid > 0, "projet cree")

    def upload_and_import(path, kind, company=None):
        with open(path, "rb") as f:
            files = {"file": (path.split("/")[-1], f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
            data = {"kind": kind}
            if company:
                data["company_name"] = company
            r = requests.post(f"{BASE}/api/projects/{pid}/files/upload", files=files, data=data)
        r.raise_for_status()
        info = r.json()
        mapping = info["suggested_mapping"]
        check(mapping.get("designation"), f"mapping auto-detecte pour {path}")
        r2 = requests.post(
            f"{BASE}/api/projects/{pid}/files/{info['file_id']}/import",
            json={"sheet_name": info["sheets"][0], "header_row": 0, "mapping": mapping, "company_name": company},
        )
        r2.raise_for_status()
        return r2.json()

    dpgf_info = upload_and_import(f"{SAMPLE_DIR}/DPGF_reference.xlsx", "DPGF")
    check(dpgf_info["row_count"] > 0, f"DPGF importee ({dpgf_info['row_count']} lignes)")

    for company, fname in [("Entreprise A", "Offre_EntrepriseA.xlsx"), ("Entreprise B", "Offre_EntrepriseB.xlsx"), ("Entreprise C", "Offre_EntrepriseC.xlsx")]:
        info = upload_and_import(f"{SAMPLE_DIR}/{fname}", "OFFER", company)
        check(info["row_count"] > 0, f"Offre {company} importee ({info['row_count']} lignes)")

    r = requests.post(f"{BASE}/api/projects/{pid}/matching/run")
    r.raise_for_status()
    job_id = r.json()["job_id"]
    print(f"Job de rapprochement lance: {job_id}")

    t0 = time.time()
    while True:
        r = requests.get(f"{BASE}/api/projects/{pid}/matching/jobs/{job_id}")
        r.raise_for_status()
        status = r.json()
        elapsed = time.time() - t0
        print(f"  [{elapsed:5.1f}s] stage={status['stage']} processed={status['processed']}/{status['total']}")
        if status["done"]:
            check(not status["error"], f"rapprochement termine sans erreur (erreur={status['error']})")
            break
        if elapsed > 300:
            raise AssertionError("Timeout rapprochement")
        time.sleep(1)

    print(f"Duree totale du rapprochement : {time.time() - t0:.1f}s")

    r = requests.get(f"{BASE}/api/projects/{pid}/comparison")
    r.raise_for_status()
    table = r.json()
    check(len(table["rows"]) > 0, f"tableau de comparaison genere ({len(table['rows'])} lignes)")
    check(len(table["companies"]) == 3, "3 entreprises presentes dans le tableau")

    n_ok = sum(1 for row in table["rows"] for c in row["prix"].values() if c["statut"] == "OK")
    n_manquant = sum(1 for row in table["rows"] if row["statut_global"] == "MANQUANT")
    n_hors = len(table["extra_rows"])
    print(f"  lignes OK={n_ok} manquantes={n_manquant} hors_dpgf={n_hors}")
    check(n_ok > 0, "des lignes ont ete rapprochees avec succes")

    n_variants = sum(1 for row in table["rows"] for c in row["prix"].values() if c.get("variant_detected"))
    print(f"  variantes techniques detectees: {n_variants}")

    r = requests.get(f"{BASE}/api/projects/{pid}/dashboard")
    r.raise_for_status()
    dash = r.json()
    check("totaux_par_entreprise" in dash, "dashboard genere")
    print("  totaux par entreprise:", dash["totaux_par_entreprise"])

    first_ok_match_id = None
    for row in table["rows"]:
        for c in row["prix"].values():
            if c["statut"] == "OK":
                first_ok_match_id = c["match_id"]
                break
        if first_ok_match_id:
            break
    check(first_ok_match_id is not None, "au moins un match_id OK trouve")
    r = requests.post(f"{BASE}/api/projects/{pid}/matches/{first_ok_match_id}/accept", json={"comment": "test"})
    r.raise_for_status()
    check(r.json()["validation_status"] == "VALIDE", "validation 'accepter' fonctionnelle")

    r = requests.get(f"{BASE}/api/projects/{pid}/export")
    r.raise_for_status()
    check(len(r.content) > 5000, f"export excel genere ({len(r.content)} octets)")
    with open("/tmp/export_test.xlsx", "wb") as f:
        f.write(r.content)

    print("\nTOUS LES TESTS SONT PASSES.")


if __name__ == "__main__":
    main()
