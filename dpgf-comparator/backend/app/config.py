"""Configuration centrale de l'application."""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("DPGF_DATA_DIR", BASE_DIR / "storage"))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "app.db"
INDEX_DIR = DATA_DIR / "faiss_index"

for d in (DATA_DIR, UPLOAD_DIR, INDEX_DIR):
    d.mkdir(parents=True, exist_ok=True)

DATABASE_URL = f"sqlite:///{DB_PATH}"

# --------------------------------------------------------------------------
# Modele d'embeddings semantiques
# --------------------------------------------------------------------------
EMBEDDING_MODEL_NAME = os.environ.get("DPGF_EMBEDDING_MODEL", "intfloat/multilingual-e5-base")
EMBEDDING_DIM = 768
EMBEDDING_BATCH_SIZE = int(os.environ.get("DPGF_EMBEDDING_BATCH_SIZE", "128"))
# Les designations d'un DPGF depassent tres rarement 40-50 mots ; on tronque
# les sequences pour accelerer nettement l'inference CPU (impact negligeable
# sur la qualite semantique pour ce type de texte court).
EMBEDDING_MAX_SEQ_LENGTH = int(os.environ.get("DPGF_EMBEDDING_MAX_SEQ_LENGTH", "64"))
EMBEDDING_USE_QUANTIZATION = os.environ.get("DPGF_EMBEDDING_QUANTIZATION", "1") != "0"
SEMANTIC_TOP_K = 5

# --------------------------------------------------------------------------
# Ponderation du score global (doit sommer a 1.0)
# --------------------------------------------------------------------------
SCORE_WEIGHTS = {
    "ia": 0.50,
    "chapitre": 0.15,
    "sous_chapitre": 0.10,
    "unite": 0.10,
    "quantite": 0.10,
    "position": 0.05,
}

# --------------------------------------------------------------------------
# Seuils de confiance (indice global 0-100)
# --------------------------------------------------------------------------
CONFIDENCE_GREEN_MIN = 95.0
CONFIDENCE_ORANGE_MIN = 85.0

# Seuils moteur de rapprochement
EXACT_MATCH_MIN_SCORE = 100.0
FUZZY_MATCH_MIN_SCORE = 90.0  # score rapidfuzz (0-100) pour considerer un match "fort" niveau 2
FUZZY_CANDIDATE_MIN_SCORE = 55.0  # score minimal pour meme etre candidat
SEMANTIC_ESCALATION_THRESHOLD = 95.0  # si score combine (exact/fuzzy) deja >= a ce seuil, on n'escalade pas vers l'IA
NO_MATCH_SCORE_THRESHOLD = 50.0  # sous ce score, une ligne offre est consideree "hors DPGF"

# Detection d'anomalies tarifaires (par rapport a la mediane inter-entreprises)
PRICE_ANOMALY_LOW_RATIO = 0.5
PRICE_ANOMALY_HIGH_RATIO = 1.8

# Ecart quantite considere "significatif"
QUANTITY_SIGNIFICANT_PCT = 5.0

MAX_ROWS_PER_FILE = 50_000

# Mots vides / termes inutiles retires lors du nettoyage des designations
STOPWORDS_FR = {
    "fourniture", "fournitures", "pose", "poses", "et", "de", "des", "du", "la", "le", "les",
    "un", "une", "au", "aux", "en", "avec", "pour", "sur", "dans", "par", "compris", "y",
    "compris,", "comprenant", "incluant", "type", "modele", "environ", "soit", "dont",
    "compose", "composee", "ci-apres", "suivant", "selon", "cf", "voir", "cctp", "conforme",
    "conformement", "l", "d", "ou", "ainsi", "que", "qui", "ce", "cette", "ces",
}

FRONTEND_DIR = BASE_DIR.parent / "frontend"
