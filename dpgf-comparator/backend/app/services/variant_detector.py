"""Detection des variantes techniques entre une ligne DPGF et une ligne offre :
changements de marque, modele, puissance, diametre, debit, materiau.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .text_preprocessing import strip_accents

BRANDS = [
    "daikin", "mitsubishi", "mitsubishi electric", "toshiba", "hitachi", "panasonic",
    "fujitsu", "lg", "samsung", "carrier", "trane", "york", "lennox", "sabiana",
    "ciat", "clivet", "airwell", "atlantic", "de dietrich", "saunier duval",
    "vaillant", "viessmann", "chaffoteaux", "ariston", "chappee", "frisquet",
    "systemair", "aldes", "france air", "trox", "swegon", "zehnder", "vim",
    "grundfos", "wilo", "salmson", "ksb", "xylem", "flowserve", "calpeda",
    "danfoss", "honeywell", "siemens", "johnson controls", "sauter", "belimo",
    "schneider", "schneider electric", "legrand", "hager", "abb", "abb electric",
    "socomec", "eaton", "geberit", "grohe", "jacob delafon", "ideal standard",
    "roca", "uponor", "rehau", "watts", "caleffi", "comap", "somatherm",
    "acova", "sauermann", "reznor", "biral", "stiebel eltron", "nibe", "ochsner",
]
BRANDS_SORTED = sorted(BRANDS, key=len, reverse=True)

MATERIALS = [
    "cuivre etain", "acier galvanise", "acier inoxydable", "acier noir",
    "pehd", "pvc", "ppr", "pprc", "polypropylene", "polyethylene", "multicouche",
    "cuivre", "acier", "inox", "fonte", "laiton", "aluminium", "zinc", "plomb",
    "beton", "pehd", "grès", "gres", "fibrociment", "pe100", "pe80",
]
MATERIALS_SORTED = sorted(MATERIALS, key=len, reverse=True)

_POWER_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(kw|kva|kwh|w)\b")
_DIAMETER_RE = re.compile(r"(?:dn|d|diam(?:etre)?|\u00f8|o)\s*\.?\s*(\d{2,4})\b|(\d{2,4})\s*mm\b")
_FLOW_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(m3\s*/\s*h|l\s*/\s*s|l\s*/\s*min|l\s*/\s*h|m³\s*/\s*h)")
_MODEL_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9\-]{2,}")


@dataclass
class TechnicalAttributes:
    brand: str | None = None
    model: str | None = None
    power: str | None = None
    diameter: str | None = None
    flow: str | None = None
    material: str | None = None
    raw_tokens_after_brand: list[str] = field(default_factory=list)


def _clean(text: str) -> str:
    return strip_accents(str(text or "")).lower()


def extract_technical_attributes(designation: str | None) -> TechnicalAttributes:
    text = _clean(designation)
    attrs = TechnicalAttributes()

    for brand in BRANDS_SORTED:
        idx = text.find(brand)
        if idx != -1:
            attrs.brand = brand
            after = text[idx + len(brand):].strip()
            tokens = _MODEL_TOKEN_RE.findall(after)
            # Le "modele" est en general le(s) mot(s) qui suivent immediatement la marque.
            model_tokens = []
            for tok in tokens[:3]:
                if _POWER_RE.match(tok) or tok.isdigit():
                    break
                model_tokens.append(tok)
            if model_tokens:
                attrs.model = " ".join(model_tokens)
            attrs.raw_tokens_after_brand = tokens
            break

    m = _POWER_RE.search(text)
    if m:
        attrs.power = f"{m.group(1).replace(',', '.')}{m.group(2)}"

    m = _DIAMETER_RE.search(text)
    if m:
        val = m.group(1) or m.group(2)
        attrs.diameter = f"{val}mm"

    m = _FLOW_RE.search(text)
    if m:
        unit = re.sub(r"\s+", "", m.group(2))
        attrs.flow = f"{m.group(1).replace(',', '.')}{unit}"

    for material in MATERIALS_SORTED:
        if material in text:
            attrs.material = material
            break

    return attrs


def compare_attributes(dpgf_text: str | None, offer_text: str | None) -> dict:
    """Compare les attributs techniques extraits des deux designations.

    Retourne un dict {variant_detected: bool, details: {champ: {dpgf, offre}}}.
    """
    a = extract_technical_attributes(dpgf_text)
    b = extract_technical_attributes(offer_text)

    details = {}
    for field_name in ("brand", "model", "power", "diameter", "flow", "material"):
        va = getattr(a, field_name)
        vb = getattr(b, field_name)
        if va and vb and va != vb:
            details[field_name] = {"dpgf": va, "offre": vb}

    return {
        "variant_detected": len(details) > 0,
        "details": details,
        "dpgf_attributes": a.__dict__,
        "offer_attributes": b.__dict__,
    }


VARIANT_LABELS = {
    "brand": "Changement de marque",
    "model": "Changement de modele",
    "power": "Changement de puissance",
    "diameter": "Changement de diametre",
    "flow": "Changement de debit",
    "material": "Changement de materiau",
}
