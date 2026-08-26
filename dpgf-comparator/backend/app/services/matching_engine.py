"""Moteur de rapprochement multi-niveaux DPGF <-> offres.

Niveau 0 (appris)   : base de connaissances metier (rapprochements deja
                       valides par un utilisateur sur d'autres projets).
Niveau 1 (exact)    : reference et/ou designation strictement identiques
                       apres normalisation.
Niveau 2 (approche)  : similarite textuelle RapidFuzz (Levenshtein et al.),
                       calculee par lots (rapidfuzz.process.cdist) au sein
                       de chaque chapitre pour rester performant sur de
                       gros volumes.
Niveau 3 (semantique): Sentence-Transformers (intfloat/multilingual-e5-base)
                       + recherche vectorielle FAISS, uniquement pour les
                       lignes non resolues avec confiance suffisante par les
                       niveaux 1 et 2 (optimisation cle pour respecter les
                       contraintes de performance sur 50 000 lignes).

Score global = 50% IA + 15% chapitre + 10% sous-chapitre + 10% unite
             + 10% quantite + 5% position.
"""
from __future__ import annotations

import time
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from rapidfuzz import fuzz, process
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .. import config
from ..models import FileImport, LearnedMatch, LineItem, MatchResult
from . import embeddings
from .text_preprocessing import normalize_reference, normalize_unit
from .variant_detector import compare_attributes


@dataclass
class Candidate:
    dpgf_line_id: int
    ia_score: float
    level: str  # APPRIS | EXACT | FUZZY | IA


@dataclass
class MatchProgress:
    stage: str = "init"
    processed: int = 0
    total: int = 0
    started_at: float = field(default_factory=time.time)
    done: bool = False
    error: str | None = None

    def to_dict(self) -> dict:
        elapsed = time.time() - self.started_at
        return {
            "stage": self.stage,
            "processed": self.processed,
            "total": self.total,
            "elapsed_seconds": round(elapsed, 1),
            "done": self.done,
            "error": self.error,
        }


def _fuzzy_score(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return max(
        fuzz.token_sort_ratio(a, b),
        fuzz.WRatio(a, b),
    )


def score_chapitre(dpgf: LineItem, offer: LineItem) -> float:
    a, b = (dpgf.chapitre or "").strip().lower(), (offer.chapitre or "").strip().lower()
    if not a and not b:
        return 100.0
    if not a or not b:
        return 40.0
    if a == b:
        return 100.0
    return float(fuzz.token_sort_ratio(a, b))


def score_sous_chapitre(dpgf: LineItem, offer: LineItem) -> float:
    a, b = (dpgf.sous_chapitre or "").strip().lower(), (offer.sous_chapitre or "").strip().lower()
    if not a and not b:
        return 100.0
    if not a or not b:
        return 40.0
    if a == b:
        return 100.0
    return float(fuzz.token_sort_ratio(a, b))


def score_unite(dpgf: LineItem, offer: LineItem) -> float:
    a, b = normalize_unit(dpgf.unite), normalize_unit(offer.unite)
    if not a and not b:
        return 100.0
    if not a or not b:
        return 50.0
    return 100.0 if a == b else 20.0


def score_quantite(dpgf: LineItem, offer: LineItem) -> float:
    qa, qb = dpgf.quantite, offer.quantite
    if qa is None or qb is None:
        return 50.0
    if qa == 0 and qb == 0:
        return 100.0
    if qa == 0:
        return 0.0
    pct = abs(qb - qa) / abs(qa) * 100.0
    return float(max(0.0, 100.0 - min(pct, 100.0)))


def score_position(dpgf: LineItem, offer: LineItem) -> float:
    diff = abs((dpgf.position_ratio or 0.0) - (offer.position_ratio or 0.0))
    return float(max(0.0, 100.0 - diff * 100.0))


def compute_score_global(ia: float, chap: float, sous: float, unite: float, qte: float, pos: float) -> float:
    w = config.SCORE_WEIGHTS
    return round(
        ia * w["ia"]
        + chap * w["chapitre"]
        + sous * w["sous_chapitre"]
        + unite * w["unite"]
        + qte * w["quantite"]
        + pos * w["position"],
        2,
    )


def confidence_from_score(score: float) -> str:
    if score >= config.CONFIDENCE_GREEN_MIN:
        return "VERT"
    if score >= config.CONFIDENCE_ORANGE_MIN:
        return "ORANGE"
    return "ROUGE"


class MatchingEngine:
    def __init__(self, db: Session, project_id: int, progress: MatchProgress | None = None):
        self.db = db
        self.project_id = project_id
        self.progress = progress or MatchProgress()

    # ------------------------------------------------------------------
    def run(self) -> dict:
        p = self.progress
        p.stage = "chargement"
        dpgf_lines = (
            self.db.query(LineItem)
            .filter(LineItem.project_id == self.project_id, LineItem.kind == "DPGF", LineItem.is_chapter_row == False)  # noqa: E712
            .all()
        )
        if not dpgf_lines:
            raise ValueError("Aucune ligne DPGF chargee pour ce projet.")

        offer_files = (
            self.db.query(FileImport)
            .filter(FileImport.project_id == self.project_id, FileImport.kind == "OFFER", FileImport.status == "READY")
            .all()
        )
        if not offer_files:
            raise ValueError("Aucune offre entreprise chargee pour ce projet.")

        # Nettoyage des anciens resultats
        self.db.execute(delete(MatchResult).where(MatchResult.project_id == self.project_id))
        self.db.commit()

        dpgf_by_id = {l.id: l for l in dpgf_lines}
        dpgf_ref_index: dict[str, list[int]] = defaultdict(list)
        dpgf_desig_index: dict[str, list[int]] = defaultdict(list)
        dpgf_by_chapitre: dict[str, list[LineItem]] = defaultdict(list)
        for l in dpgf_lines:
            ref_norm = normalize_reference(l.reference)
            if ref_norm:
                dpgf_ref_index[ref_norm].append(l.id)
            if l.designation_norm:
                dpgf_desig_index[l.designation_norm].append(l.id)
            chap_key = (l.chapitre or "").strip().lower()
            dpgf_by_chapitre[chap_key].append(l)

        learned = self._load_learned_matches()

        p.stage = "index_semantique_dpgf"
        dpgf_index = self._ensure_dpgf_index(dpgf_lines)

        total_offer_lines = sum(
            self.db.query(LineItem)
            .filter(LineItem.file_id == f.id, LineItem.is_chapter_row == False)  # noqa: E712
            .count()
            for f in offer_files
        )
        p.total = total_offer_lines
        p.stage = "rapprochement"

        summary = {"companies": {}}

        for offer_file in offer_files:
            offer_lines = (
                self.db.query(LineItem)
                .filter(LineItem.file_id == offer_file.id, LineItem.is_chapter_row == False)  # noqa: E712
                .all()
            )
            results = self._match_offer_file(
                offer_file, offer_lines, dpgf_by_id, dpgf_ref_index, dpgf_desig_index,
                dpgf_by_chapitre, dpgf_index, learned,
            )
            self._finalize_and_persist(offer_file, offer_lines, dpgf_lines, results)
            summary["companies"][offer_file.company_name or offer_file.original_filename] = {
                "offer_file_id": offer_file.id,
                "total_offer_lines": len(offer_lines),
            }
            p.processed += len(offer_lines)

        p.stage = "analyse_prix"
        from . import stats_service

        stats_service.compute_price_anomalies(self.db, self.project_id)
        self.db.commit()

        p.stage = "termine"
        p.done = True
        return summary

    # ------------------------------------------------------------------
    def _load_learned_matches(self) -> dict[str, str]:
        rows = self.db.query(LearnedMatch).all()
        best: dict[str, tuple[str, int]] = {}
        for r in rows:
            cur = best.get(r.designation_norm_offer)
            if cur is None or r.hit_count > cur[1]:
                best[r.designation_norm_offer] = (r.designation_norm_dpgf, r.hit_count)
        return {k: v[0] for k, v in best.items()}

    def _ensure_dpgf_index(self, dpgf_lines: list[LineItem]) -> embeddings.ProjectVectorIndex:
        idx = embeddings.get_or_create_index(self.project_id)
        expected_ids = sorted(l.id for l in dpgf_lines)
        current_ids = sorted(idx.line_ids.tolist()) if idx.line_ids is not None else []
        if idx.index is not None and current_ids == expected_ids:
            return idx
        texts = [l.designation for l in dpgf_lines]
        vectors = embeddings.encode_texts(texts, prefix="passage: ")
        idx.build([l.id for l in dpgf_lines], vectors)
        return idx

    # ------------------------------------------------------------------
    def _match_offer_file(
        self, offer_file, offer_lines, dpgf_by_id, dpgf_ref_index, dpgf_desig_index,
        dpgf_by_chapitre, dpgf_index, learned,
    ) -> dict[int, list[Candidate]]:
        candidates_by_offer: dict[int, list[Candidate]] = {}
        needs_semantic: list[LineItem] = []

        # -- Niveaux 0 (appris) + 1 (exact) -----------------------------
        for ol in offer_lines:
            cands: list[Candidate] = []
            ref_norm = normalize_reference(ol.reference)
            if ref_norm and ref_norm in dpgf_ref_index:
                for did in dpgf_ref_index[ref_norm]:
                    cands.append(Candidate(did, 100.0, "EXACT"))
            if ol.designation_norm and ol.designation_norm in dpgf_desig_index:
                for did in dpgf_desig_index[ol.designation_norm]:
                    cands.append(Candidate(did, 100.0, "EXACT"))
            if ol.designation_norm in learned:
                dpgf_norm_target = learned[ol.designation_norm]
                for did in dpgf_desig_index.get(dpgf_norm_target, []):
                    cands.append(Candidate(did, 100.0, "APPRIS"))
            candidates_by_offer[ol.id] = cands
            best_so_far = max((c.ia_score for c in cands), default=0.0)
            if best_so_far < config.SEMANTIC_ESCALATION_THRESHOLD:
                needs_semantic.append(ol)

        # -- Niveau 2 (fuzzy, par lots, groupe par chapitre) ------------
        still_needing_semantic: list[LineItem] = []
        chap_groups: dict[str, list[LineItem]] = defaultdict(list)
        for ol in needs_semantic:
            chap_groups[(ol.chapitre or "").strip().lower()].append(ol)

        for chap_key, group_offers in chap_groups.items():
            pool = dpgf_by_chapitre.get(chap_key) or []
            if not pool:
                # Pas de chapitre correspondant : on retente sur l'ensemble du DPGF
                pool = [l for lst in dpgf_by_chapitre.values() for l in lst]
            pool_norms = [l.designation_norm or "" for l in pool]
            offer_norms = [ol.designation_norm or "" for ol in group_offers]
            if not pool_norms or not any(offer_norms):
                still_needing_semantic.extend(group_offers)
                continue
            try:
                score_matrix = process.cdist(
                    offer_norms, pool_norms, scorer=fuzz.token_sort_ratio, workers=-1,
                )
            except Exception:
                score_matrix = np.array(
                    [[fuzz.token_sort_ratio(o, p) for p in pool_norms] for o in offer_norms]
                )
            top_n = min(3, len(pool))
            for row_i, ol in enumerate(group_offers):
                row = score_matrix[row_i]
                top_idx = np.argsort(row)[::-1][:top_n]
                added_high_conf = False
                for idx in top_idx:
                    sc = float(row[idx])
                    if sc >= config.FUZZY_CANDIDATE_MIN_SCORE:
                        candidates_by_offer[ol.id].append(Candidate(pool[idx].id, sc, "FUZZY"))
                        if sc >= config.SEMANTIC_ESCALATION_THRESHOLD:
                            added_high_conf = True
                if not added_high_conf:
                    still_needing_semantic.append(ol)

        # -- Niveau 3 (semantique IA) ------------------------------------
        if still_needing_semantic:
            texts = [ol.designation for ol in still_needing_semantic]
            vectors = embeddings.encode_texts(texts, prefix="query: ")
            scores, ids = dpgf_index.search(vectors, top_k=config.SEMANTIC_TOP_K)
            for row_i, ol in enumerate(still_needing_semantic):
                for col in range(ids.shape[1]):
                    did = int(ids[row_i, col])
                    if did < 0 or did not in dpgf_by_id:
                        continue
                    sim = float(scores[row_i, col])
                    ia_score = max(0.0, min(100.0, sim * 100.0))
                    candidates_by_offer[ol.id].append(Candidate(did, ia_score, "IA"))

        return candidates_by_offer

    # ------------------------------------------------------------------
    def _finalize_and_persist(self, offer_file, offer_lines, dpgf_lines, candidates_by_offer):
        offer_by_id = {ol.id: ol for ol in offer_lines}
        dpgf_by_id = {l.id: l for l in dpgf_lines}

        scored: dict[int, list[tuple[float, Candidate]]] = {}
        for ol in offer_lines:
            ol_scored = []
            seen: dict[int, Candidate] = {}
            for c in candidates_by_offer.get(ol.id, []):
                existing = seen.get(c.dpgf_line_id)
                if existing is None or c.ia_score > existing.ia_score:
                    seen[c.dpgf_line_id] = c
            for c in seen.values():
                dl = dpgf_by_id.get(c.dpgf_line_id)
                if dl is None:
                    continue
                g = compute_score_global(
                    c.ia_score,
                    score_chapitre(dl, ol),
                    score_sous_chapitre(dl, ol),
                    score_unite(dl, ol),
                    score_quantite(dl, ol),
                    score_position(dl, ol),
                )
                ol_scored.append((g, c))
            ol_scored.sort(key=lambda t: t[0], reverse=True)
            scored[ol.id] = ol_scored

        # Resolution des conflits (un meme DPGF choisi par plusieurs lignes offre) :
        # affectation gloutonne globale en O(N log N), en traitant toutes les
        # paires (ligne offre, candidat DPGF) par score global decroissant.
        # Bien plus scalable que des rounds successifs sur de gros volumes.
        all_pairs: list[tuple[float, int, Candidate]] = []
        for ol in offer_lines:
            for score, cand in scored.get(ol.id, []):
                all_pairs.append((score, ol.id, cand))
        all_pairs.sort(key=lambda t: t[0], reverse=True)

        assigned_offer: set[int] = set()
        assigned_dpgf: set[int] = set()
        chosen: dict[int, tuple[Candidate | None, float]] = {}
        for score, oid, cand in all_pairs:
            if oid in assigned_offer or cand.dpgf_line_id in assigned_dpgf:
                continue
            assigned_offer.add(oid)
            assigned_dpgf.add(cand.dpgf_line_id)
            chosen[oid] = (cand, score)
        for ol in offer_lines:
            if ol.id not in chosen:
                chosen[ol.id] = (None, 0.0)

        matched_dpgf_ids: set[int] = set()
        results_to_insert: list[MatchResult] = []

        for ol in offer_lines:
            cand, score = chosen.get(ol.id, (None, 0.0))
            if cand is None or score < config.NO_MATCH_SCORE_THRESHOLD:
                mr = MatchResult(
                    project_id=self.project_id,
                    offer_file_id=offer_file.id,
                    company_name=offer_file.company_name,
                    dpgf_line_id=None,
                    offer_line_id=ol.id,
                    score_ia=0.0, score_chapitre=0.0, score_sous_chapitre=0.0,
                    score_unite=0.0, score_quantite=0.0, score_position=0.0,
                    score_global=score,
                    confidence="ROUGE",
                    level_used="AUCUN",
                    statut="HORS_DPGF",
                    validation_status="PROPOSE",
                )
                results_to_insert.append(mr)
                continue

            dl = dpgf_by_id[cand.dpgf_line_id]
            matched_dpgf_ids.add(dl.id)
            sc_chap = score_chapitre(dl, ol)
            sc_sous = score_sous_chapitre(dl, ol)
            sc_unite = score_unite(dl, ol)
            sc_qte = score_quantite(dl, ol)
            sc_pos = score_position(dl, ol)

            variant = compare_attributes(dl.designation, ol.designation)

            ecart_qte = None
            ecart_qte_pct = None
            if dl.quantite is not None and ol.quantite is not None:
                ecart_qte = round(ol.quantite - dl.quantite, 4)
                if dl.quantite:
                    ecart_qte_pct = round(ecart_qte / dl.quantite * 100.0, 2)

            ecart_pu = None
            ecart_pu_pct = None
            ecart_total = None
            surcout = None
            economie = None
            if dl.prix_unitaire is not None and ol.prix_unitaire is not None:
                ecart_pu = round(ol.prix_unitaire - dl.prix_unitaire, 4)
                if dl.prix_unitaire:
                    ecart_pu_pct = round(ecart_pu / dl.prix_unitaire * 100.0, 2)
            if dl.prix_total is not None and ol.prix_total is not None:
                ecart_total = round(ol.prix_total - dl.prix_total, 2)
                surcout = round(max(ecart_total, 0.0), 2)
                economie = round(max(-ecart_total, 0.0), 2)

            mr = MatchResult(
                project_id=self.project_id,
                offer_file_id=offer_file.id,
                company_name=offer_file.company_name,
                dpgf_line_id=dl.id,
                offer_line_id=ol.id,
                score_ia=round(cand.ia_score, 2),
                score_chapitre=round(sc_chap, 2),
                score_sous_chapitre=round(sc_sous, 2),
                score_unite=round(sc_unite, 2),
                score_quantite=round(sc_qte, 2),
                score_position=round(sc_pos, 2),
                score_global=score,
                confidence=confidence_from_score(score),
                level_used=cand.level,
                statut="OK",
                variant_detected=variant["variant_detected"],
                variant_details=variant["details"] if variant["variant_detected"] else None,
                ecart_quantite=ecart_qte,
                ecart_quantite_pct=ecart_qte_pct,
                ecart_prix_u=ecart_pu,
                ecart_prix_u_pct=ecart_pu_pct,
                ecart_total=ecart_total,
                surcout=surcout,
                economie=economie,
                validation_status="PROPOSE",
                alternatives=[
                    {
                        "dpgf_line_id": c.dpgf_line_id,
                        "designation": dpgf_by_id[c.dpgf_line_id].designation,
                        "score_ia": round(c.ia_score, 2),
                        "level": c.level,
                    }
                    for _, c in scored.get(ol.id, [])[:5]
                    if c.dpgf_line_id in dpgf_by_id
                ],
            )
            results_to_insert.append(mr)

        for dl in dpgf_lines:
            if dl.id not in matched_dpgf_ids:
                mr = MatchResult(
                    project_id=self.project_id,
                    offer_file_id=offer_file.id,
                    company_name=offer_file.company_name,
                    dpgf_line_id=dl.id,
                    offer_line_id=None,
                    score_ia=0.0, score_chapitre=0.0, score_sous_chapitre=0.0,
                    score_unite=0.0, score_quantite=0.0, score_position=0.0,
                    score_global=0.0,
                    confidence="ROUGE",
                    level_used="AUCUN",
                    statut="MANQUANT",
                    validation_status="PROPOSE",
                )
                results_to_insert.append(mr)

        self.db.bulk_save_objects(results_to_insert)
        self.db.commit()
