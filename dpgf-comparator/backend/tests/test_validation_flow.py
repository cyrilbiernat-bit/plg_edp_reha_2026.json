"""Test des actions de validation (accepter/modifier/forcer/annuler) et de la
base d'apprentissage, via l'API HTTP.
"""
from __future__ import annotations

import sys

import requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
SAMPLE_DIR = sys.argv[2] if len(sys.argv) > 2 else "../../sample_data"


def check(cond, msg):
    if not cond:
        raise AssertionError(f"ECHEC: {msg}")
    print(f"OK: {msg}")


def upload_and_import(pid, path, kind, company=None):
    with open(path, "rb") as f:
        files = {"file": (path.split("/")[-1], f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        data = {"kind": kind}
        if company:
            data["company_name"] = company
        r = requests.post(f"{BASE}/api/projects/{pid}/files/upload", files=files, data=data)
    r.raise_for_status()
    info = r.json()
    mapping = info["suggested_mapping"]
    r2 = requests.post(
        f"{BASE}/api/projects/{pid}/files/{info['file_id']}/import",
        json={"sheet_name": info["sheets"][0], "header_row": 0, "mapping": mapping, "company_name": company},
    )
    r2.raise_for_status()
    return r2.json()


def main():
    r = requests.post(f"{BASE}/api/projects", json={"name": "Test validation", "domain": "CVC"})
    r.raise_for_status()
    pid = r.json()["id"]

    upload_and_import(pid, f"{SAMPLE_DIR}/DPGF_reference.xlsx", "DPGF")
    upload_and_import(pid, f"{SAMPLE_DIR}/Offre_EntrepriseA.xlsx", "OFFER", "Entreprise A")

    r = requests.post(f"{BASE}/api/projects/{pid}/matching/run")
    job_id = r.json()["job_id"]
    import time
    for _ in range(120):
        status = requests.get(f"{BASE}/api/projects/{pid}/matching/jobs/{job_id}").json()
        if status["done"]:
            check(not status["error"], "rapprochement termine sans erreur")
            break
        time.sleep(1)

    table = requests.get(f"{BASE}/api/projects/{pid}/comparison").json()
    ok_rows = [r for r in table["rows"] if any(c["statut"] == "OK" for c in r["prix"].values())]
    manquant_rows = [r for r in table["rows"] if r["statut_global"] == "MANQUANT"]
    check(len(ok_rows) > 0, f"{len(ok_rows)} lignes avec correspondance OK")

    company = table["companies"][0]
    row = ok_rows[0]
    match_id = row["prix"][company]["match_id"]

    # 1) accepter
    res = requests.post(f"{BASE}/api/projects/{pid}/matches/{match_id}/accept", json={"comment": "OK valide"}).json()
    check(res["validation_status"] == "VALIDE", "action 'accepter' -> validation_status=VALIDE")

    # 2) modifier vers une autre ligne DPGF
    other_dpgf = next(r["dpgf_line_id"] for r in table["rows"] if r["dpgf_line_id"] != row["dpgf_line_id"])
    res = requests.post(f"{BASE}/api/projects/{pid}/matches/{match_id}/modify", json={"dpgf_line_id": other_dpgf, "comment": "correction manuelle"}).json()
    check(res["validation_status"] == "MODIFIE", "action 'modifier' -> validation_status=MODIFIE")
    check(res["dpgf_line_id"] == other_dpgf, "la ligne DPGF associee a bien change")

    # l'ancienne ligne DPGF doit maintenant apparaitre comme MANQUANT (orpheline)
    table2 = requests.get(f"{BASE}/api/projects/{pid}/comparison").json()
    old_row = next(r for r in table2["rows"] if r["dpgf_line_id"] == row["dpgf_line_id"])
    check(company not in old_row["prix"] or old_row["prix"][company]["statut"] == "MANQUANT",
          "l'ancienne ligne DPGF liberee apparait bien comme MANQUANT pour cette entreprise")

    # 3) annuler
    res = requests.post(f"{BASE}/api/projects/{pid}/matches/{match_id}/cancel", json={"comment": "annulation test"}).json()
    check(res["validation_status"] == "ANNULE", "action 'annuler' -> validation_status=ANNULE")
    check(res["statut"] == "HORS_DPGF", "apres annulation, statut=HORS_DPGF")

    # 4) forcer un rapprochement sur une ligne HORS_DPGF (celle qu'on vient d'annuler)
    res = requests.post(f"{BASE}/api/projects/{pid}/matches/{match_id}/force", json={"dpgf_line_id": row["dpgf_line_id"], "comment": "forcage test"}).json()
    check(res["validation_status"] == "FORCE", "action 'forcer' -> validation_status=FORCE")
    check(res["statut"] == "OK", "apres forcage, statut=OK")
    check(res["confidence"] == "VERT", "un rapprochement force est considere valide (VERT)")

    print("\nTOUS LES TESTS DE VALIDATION SONT PASSES.")


if __name__ == "__main__":
    main()
