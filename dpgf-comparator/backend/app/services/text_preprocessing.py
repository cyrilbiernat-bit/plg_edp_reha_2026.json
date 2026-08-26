"""Pretraitement des designations avant tout rapprochement.

Etapes appliquees (dans l'ordre) :
  1. suppression des accents
  2. conversion en minuscules
  3. suppression de la ponctuation
  4. suppression des caracteres speciaux
  5. uniformisation des espaces
  6. nettoyage des termes inutiles (stopwords metier)

Exemple :
  "Fourniture et pose d'une PAC air/eau" -> "pac air eau"
"""
from __future__ import annotations

import re

from unidecode import unidecode

from ..config import STOPWORDS_FR

_PUNCT_RE = re.compile(r"[^\w\s]", re.UNICODE)
_MULTI_SPACE_RE = re.compile(r"\s+")
_DIGIT_UNIT_GLUE_RE = re.compile(r"(\d)\s+(kw|mm|dn|m3|l|kg|ml|bar|v|a)\b")


def strip_accents(text: str) -> str:
    return unidecode(text)


def normalize_designation(text: str | None, remove_stopwords: bool = True) -> str:
    """Normalise une designation pour le rapprochement (niveaux 1 et 2)."""
    if text is None:
        return ""
    txt = str(text)
    txt = strip_accents(txt)
    txt = txt.lower()
    # Uniformise les separateurs habituels avant suppression de ponctuation
    txt = txt.replace("/", " ").replace("-", " ").replace("_", " ")
    txt = _PUNCT_RE.sub(" ", txt)
    txt = _MULTI_SPACE_RE.sub(" ", txt).strip()

    if remove_stopwords:
        tokens = [t for t in txt.split(" ") if t and t not in STOPWORDS_FR]
        txt = " ".join(tokens)
    else:
        txt = _MULTI_SPACE_RE.sub(" ", txt).strip()
    return txt


def normalize_light(text: str | None) -> str:
    """Normalisation legere (sans suppression de stopwords), utilisee pour
    l'IA semantique qui a besoin d'un maximum de contexte linguistique."""
    if text is None:
        return ""
    txt = str(text).strip()
    txt = _MULTI_SPACE_RE.sub(" ", txt)
    return txt


def normalize_unit(text: str | None) -> str:
    if not text:
        return ""
    txt = strip_accents(str(text)).lower().strip()
    txt = txt.replace(".", "").replace(" ", "")
    aliases = {
        "u": "u", "unite": "u", "unites": "u", "ens": "ens", "ensemble": "ens",
        "ml": "ml", "m": "m", "metre": "m", "metres": "m",
        "m2": "m2", "m²": "m2", "m3": "m3", "m³": "m3",
        "kg": "kg", "t": "t", "tonne": "t",
        "h": "h", "heure": "h", "heures": "h", "j": "j", "jour": "j", "jours": "j",
        "forfait": "ff", "ff": "ff", "lot": "lot", "pce": "u", "piece": "u", "pieces": "u",
    }
    return aliases.get(txt, txt)


def normalize_reference(text: str | None) -> str:
    if not text:
        return ""
    txt = strip_accents(str(text)).lower().strip()
    txt = re.sub(r"[^a-z0-9]", "", txt)
    return txt


def tokenize(text_norm: str) -> list[str]:
    return [t for t in text_norm.split(" ") if t]
