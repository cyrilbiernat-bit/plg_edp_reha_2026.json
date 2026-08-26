"""Gestionnaire de taches asynchrones en memoire, avec suivi de progression.

Permet de lancer le rapprochement (potentiellement long sur de gros fichiers)
en arriere-plan et d'exposer une barre de progression au frontend, plutot que
de bloquer la requete HTTP (chargement asynchrone demande par le cahier des
charges).
"""
from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, field
from typing import Callable


@dataclass
class Job:
    id: str
    kind: str
    project_id: int
    stage: str = "en_attente"
    processed: int = 0
    total: int = 0
    done: bool = False
    error: str | None = None
    result: dict | None = None


_jobs: dict[str, Job] = {}
_lock = threading.Lock()


def create_job(kind: str, project_id: int) -> Job:
    job = Job(id=str(uuid.uuid4()), kind=kind, project_id=project_id)
    with _lock:
        _jobs[job.id] = job
    return job


def get_job(job_id: str) -> Job | None:
    with _lock:
        return _jobs.get(job_id)


def run_in_background(job: Job, target: Callable[[Job], dict]) -> None:
    def _runner():
        try:
            result = target(job)
            job.result = result
            job.done = True
            job.stage = "termine"
        except Exception as exc:  # pragma: no cover
            job.error = str(exc)
            job.done = True
            job.stage = "erreur"

    thread = threading.Thread(target=_runner, daemon=True)
    thread.start()
