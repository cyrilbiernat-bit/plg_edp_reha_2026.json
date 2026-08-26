"""Gestion du modele d'embeddings semantiques (Sentence Transformers) et de
l'index vectoriel FAISS associe a chaque DPGF de reference.

Modele : intfloat/multilingual-e5-base (recommande : prefixer les textes par
"query: " ou "passage: " selon la documentation du modele E5).
"""
from __future__ import annotations

import threading
from pathlib import Path

import faiss
import numpy as np

from .. import config

_model_lock = threading.Lock()
_model = None


def get_model():
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                from sentence_transformers import SentenceTransformer

                try:
                    import torch

                    torch.set_num_threads(max(1, (__import__("os").cpu_count() or 4)))
                except Exception:
                    pass
                model = SentenceTransformer(config.EMBEDDING_MODEL_NAME)
                model.max_seq_length = config.EMBEDDING_MAX_SEQ_LENGTH
                if config.EMBEDDING_USE_QUANTIZATION:
                    try:
                        import torch

                        model[0].auto_model = torch.quantization.quantize_dynamic(
                            model[0].auto_model, {torch.nn.Linear}, dtype=torch.qint8
                        )
                    except Exception:
                        pass  # la quantification dynamique n'est disponible que sur CPU x86 ; on continue sans
                _model = model
    return _model


def encode_texts(texts: list[str], prefix: str = "passage: ") -> np.ndarray:
    """Encode une liste de textes en vecteurs normalises (norme L2 = 1), ce qui
    permet d'utiliser un produit scalaire FAISS (IndexFlatIP) comme similarite
    cosinus directement."""
    if not texts:
        return np.zeros((0, config.EMBEDDING_DIM), dtype="float32")
    model = get_model()
    prefixed = [f"{prefix}{t}" if t else f"{prefix} " for t in texts]
    vectors = model.encode(
        prefixed,
        batch_size=config.EMBEDDING_BATCH_SIZE,
        show_progress_bar=False,
        convert_to_numpy=True,
        normalize_embeddings=True,
    )
    return vectors.astype("float32")


class ProjectVectorIndex:
    """Index FAISS pour les designations DPGF d'un projet, avec correspondance
    ligne <-> vecteur, persiste sur disque pour reutilisation."""

    def __init__(self, project_id: int):
        self.project_id = project_id
        self.index_path = config.INDEX_DIR / f"project_{project_id}.faiss"
        self.ids_path = config.INDEX_DIR / f"project_{project_id}_ids.npy"
        self.index: faiss.Index | None = None
        self.line_ids: np.ndarray | None = None

    def build(self, line_ids: list[int], vectors: np.ndarray) -> None:
        dim = vectors.shape[1] if vectors.size else config.EMBEDDING_DIM
        index = faiss.IndexFlatIP(dim)
        if vectors.size:
            index.add(vectors)
        self.index = index
        self.line_ids = np.array(line_ids, dtype="int64")
        faiss.write_index(index, str(self.index_path))
        np.save(self.ids_path, self.line_ids)

    def load(self) -> bool:
        if not self.index_path.exists() or not self.ids_path.exists():
            return False
        self.index = faiss.read_index(str(self.index_path))
        self.line_ids = np.load(self.ids_path)
        return True

    def search(self, query_vectors: np.ndarray, top_k: int = config.SEMANTIC_TOP_K):
        if self.index is None or self.index.ntotal == 0 or query_vectors.size == 0:
            n = query_vectors.shape[0] if query_vectors.size else 0
            return np.zeros((n, top_k), dtype="float32"), -np.ones((n, top_k), dtype="int64")
        k = min(top_k, self.index.ntotal)
        scores, idx = self.index.search(query_vectors, k)
        line_ids = self.line_ids[idx]
        line_ids = np.where(idx < 0, -1, line_ids)
        return scores, line_ids


_indexes: dict[int, ProjectVectorIndex] = {}
_indexes_lock = threading.Lock()


def get_or_create_index(project_id: int) -> ProjectVectorIndex:
    with _indexes_lock:
        if project_id not in _indexes:
            idx = ProjectVectorIndex(project_id)
            idx.load()
            _indexes[project_id] = idx
        return _indexes[project_id]


def invalidate_index(project_id: int) -> None:
    with _indexes_lock:
        _indexes.pop(project_id, None)
    idx = ProjectVectorIndex(project_id)
    for p in (idx.index_path, idx.ids_path):
        try:
            Path(p).unlink(missing_ok=True)
        except Exception:
            pass
