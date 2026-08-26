#!/usr/bin/env bash
# Demarre le serveur backend (FastAPI) qui sert egalement le frontend statique.
set -e
cd "$(dirname "$0")"
export DPGF_DATA_DIR="${DPGF_DATA_DIR:-$(pwd)/storage}"
exec python3 -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
