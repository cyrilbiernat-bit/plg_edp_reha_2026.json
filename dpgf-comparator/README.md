# Comparateur d'offres DPGF / DQE

Application web professionnelle de rapprochement et de comparaison d'offres
entreprises a partir d'une DPGF/DQE de reference, destinee a un bureau
d'etudes techniques (CVC, plomberie, CFO, CFA, SSI, VRD, TCE, lots
techniques).

Elle importe une DPGF de reference et plusieurs offres entreprises au format
Excel, effectue un rapprochement automatique ligne a ligne (meme lorsque les
designations sont reformulees) grace a un moteur multi-niveaux combinant
correspondance exacte, correspondance approchee (RapidFuzz) et correspondance
semantique par intelligence artificielle (Sentence-Transformers + FAISS), puis
propose un tableau de comparaison, un dashboard interactif et un export Excel
complet.

## Architecture

```
dpgf-comparator/
  backend/                   API FastAPI (Python)
    app/
      main.py                point d'entree FastAPI, sert aussi le frontend statique
      config.py               parametres (ponderation du score, seuils, modele IA...)
      database.py, models.py  SQLAlchemy / SQLite (projets, fichiers, lignes, matches, base d'apprentissage)
      schemas.py              schemas Pydantic
      jobs.py                 gestionnaire de taches asynchrones (rapprochement en arriere-plan)
      routers/                endpoints REST (projets, fichiers, matching, comparaison, dashboard, validation, export)
      services/
        excel_io.py           lecture/ecriture Excel (pandas/openpyxl), config. de colonnes, limite 50 000 lignes
        text_preprocessing.py nettoyage des designations (accents, ponctuation, stopwords...)
        matching_engine.py    moteur de rapprochement multi-niveaux + score pondere
        embeddings.py         Sentence-Transformers (intfloat/multilingual-e5-base) + index FAISS
        variant_detector.py   detection des variantes techniques (marque, modele, puissance, diametre, debit, materiau)
        stats_service.py      anomalies tarifaires, analyse par chapitre, donnees du dashboard
        comparison_service.py construction du tableau de comparaison fusionne
        export_service.py     export Excel multi-feuilles avec couleurs
        learning_service.py   validation utilisateur + base de connaissances reutilisable
    requirements.txt
    tests/e2e_smoke_test.py   test bout-en-bout via l'API HTTP
  frontend/                  Interface Bootstrap 5 + AG Grid + Chart.js (HTML/CSS/JS, aucune etape de build)
  sample_data/               generateur de fichiers Excel de demonstration (DPGF + 3 offres)
```

Le backend sert directement le frontend statique : une seule URL a ouvrir
(`http://localhost:8000`).

## Installation

```bash
cd dpgf-comparator/backend
python3 -m pip install -r requirements.txt
```

Le premier lancement telecharge le modele `intfloat/multilingual-e5-base`
(Sentence-Transformers, ~1 Go) depuis Hugging Face — connexion internet
necessaire une seule fois (le modele est ensuite mis en cache localement).

## Demarrage

```bash
cd dpgf-comparator/backend
./start.sh
# ou : DPGF_DATA_DIR=./storage python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Puis ouvrir `http://localhost:8000` dans un navigateur.

## Donnees de demonstration

```bash
cd dpgf-comparator/sample_data
python3 generate_samples.py --rows 600
```

Genere `DPGF_reference.xlsx` et trois offres (`Offre_EntrepriseA/B/C.xlsx`)
avec designations reformulees, ecarts de prix/quantite, lignes manquantes,
lignes hors DPGF et variantes de marque — utiles pour tester toutes les
fonctionnalites de l'application immediatement apres installation.

## Test bout-en-bout

```bash
cd dpgf-comparator/backend/tests
python3 e2e_smoke_test.py http://localhost:8000 ../../sample_data
```

Ce script exerce, via l'API HTTP, l'intégralité du parcours : creation de
projet, import DPGF + 3 offres, rapprochement, tableau de comparaison,
dashboard, validation utilisateur et export Excel.

## Fonctionnalites (correspondance avec le cahier des charges)

| # | Fonctionnalite | Implementation |
|---|---|---|
| 1 | Import Excel (.xlsx/.xls, jusqu'a 50 000 lignes, colonnes configurables et memorisables) | `excel_io.py`, modale de mapping frontend, presets de colonnes (`ColumnMappingPreset`) |
| 2 | Pretraitement des designations | `text_preprocessing.py` (accents, minuscules, ponctuation, caracteres speciaux, espaces, stopwords metier) |
| 3 | Rapprochement multi-niveaux | `matching_engine.py` : niveau 1 exact (reference/designation), niveau 2 approche (RapidFuzz, calcul par lots), niveau 3 semantique (Sentence-Transformers + FAISS, top-5) |
| 4 | Score de rapprochement pondere | `compute_score_global()` — 50% IA / 15% chapitre / 10% sous-chapitre / 10% unite / 10% quantite / 5% position |
| 5 | Indice de confiance (vert ≥95%, orange 85-94%, rouge <85%) | `confidence_from_score()`, couleurs dans la grille et l'export |
| 6 | Detection des lignes manquantes | Lignes DPGF sans correspondance -> statut `MANQUANT`, fond rouge |
| 7 | Detection des lignes supplementaires | Lignes offre sans correspondance -> statut `HORS_DPGF`, fond orange |
| 8 | Detection des variantes techniques | `variant_detector.py` (marque, modele, puissance, diametre, debit, materiau) |
| 9 | Controle des quantites | Ecarts absolus et % dans chaque `MatchResult` |
| 10 | Controle des prix | Ecart €, %, surcout, economie |
| 11 | Analyse statistique | `stats_service.line_price_stats` (min/max/moyenne/mediane) + anomalies tarifaires |
| 12 | Analyse par chapitre | `stats_service.compute_chapter_analysis` |
| 13 | Tableau de comparaison fusionne | `comparison_service.build_comparison_table` + grille AG Grid |
| 14 | Dashboard interactif | `stats_service.compute_dashboard_data` + graphiques Chart.js (totaux, chapitres, histogramme, heatmap, manquants, variantes) |
| 15 | Validation utilisateur (accepter/modifier/forcer/annuler) | `learning_service.py`, modale de detail dans la grille |
| 16 | Apprentissage / base de connaissances | Table `LearnedMatch` (rapprochements valides, reutilisee au niveau 0 du moteur) |
| 17 | Export Excel complet avec couleurs | `export_service.py` (5 feuilles) |
| 18 | Performance / 50 000 lignes | voir ci-dessous |
| 19 | Interface moderne (theme clair/sombre, filtres, recherche, tri, regroupement) | frontend Bootstrap 5 + AG Grid + Chart.js |

## Performance et strategie d'optimisation (point 18 du cahier des charges)

Le moteur applique une **escalade en cascade** : chaque ligne d'offre passe
d'abord par les niveaux 0 (base de connaissances), 1 (exact) et 2 (RapidFuzz,
calcule par lots avec `rapidfuzz.process.cdist`, restreint au chapitre pour
limiter la complexite). Seules les lignes qui ne trouvent pas de
correspondance suffisamment fiable a l'issue de ces niveaux sont envoyees au
niveau 3 (encodage Sentence-Transformers + recherche FAISS), qui est l'etape
la plus couteuse en CPU. Dans un DPGF/offre reels ou une part significative
des lignes partage une reference ou une designation tres proche, cette
strategie reduit fortement le volume de lignes necessitant un calcul
d'embedding.

Autres optimisations mises en oeuvre :
- l'index vectoriel FAISS de la DPGF (le plus couteux a construire) est
  **calcule une seule fois par projet puis persiste sur disque** et reutilise
  pour toutes les offres et les rapprochements suivants ;
- encodage par lots (batch) avec troncature de la longueur de sequence
  (les designations depassent tres rarement 40-50 mots) et quantification
  dynamique du modele pour l'inference CPU ;
- traitement Pandas vectorise pour le chargement/nettoyage des fichiers ;
- le rapprochement s'execute en tache de fond (voir `jobs.py`) avec une
  barre de progression cote frontend, plutot que de bloquer la requete HTTP.

**Mesures reelles** (environnement de developpement : CPU seul, 4 coeurs,
sans GPU — un serveur de production avec plus de coeurs ou un GPU sera
nettement plus rapide) :
- ~600 lignes DPGF x 3 offres (≈1 750 lignes d'offres) : rapprochement complet
  en **~9 a 16 secondes**, essentiellement resolu par les niveaux exact/flou.
- ~5 000 lignes DPGF x 3 offres (≈14 500 lignes d'offres, designations
  fortement reformulees) : **~45 a 48 secondes**, dont ~25-27 s pour
  l'indexation semantique initiale de la DPGF (effectuee une seule fois,
  reutilisee pour les rapprochements suivants sur ce projet).

L'objectif de 30 secondes pour 50 000 lignes du cahier des charges est
atteignable sur ce type de volumetrie **lorsque le niveau semantique n'est
sollicite que pour une fraction des lignes** (cas courant en pratique grace
aux references/codes d'articles) ou sur une infrastructure disposant de plus
de coeurs CPU/d'un GPU pour l'inference du modele. Sur un DPGF/offres ou la
quasi-totalite des lignes necessite une reformulation totale (donc un passage
systematique par le niveau 3 IA), le temps de traitement sur un CPU a 4 coeurs
depasse ce budget ; c'est une limite materielle inherente a l'inference d'un
modele transformer multilingue sans acceleration GPU, pas une limite de
l'architecture logicielle (qui reste lineaire et parallelisable). Le
parametre d'environnement `DPGF_EMBEDDING_BATCH_SIZE` et le nombre de coeurs
CPU disponibles influencent directement ce temps.

## Configuration (variables d'environnement)

| Variable | Defaut | Description |
|---|---|---|
| `DPGF_DATA_DIR` | `backend/storage` | Dossier de stockage (base SQLite, fichiers uploades, index FAISS) |
| `DPGF_EMBEDDING_MODEL` | `intfloat/multilingual-e5-base` | Modele Sentence-Transformers |
| `DPGF_EMBEDDING_BATCH_SIZE` | `128` | Taille de lot pour l'encodage |
| `DPGF_EMBEDDING_MAX_SEQ_LENGTH` | `64` | Longueur maximale de sequence (troncature) |
| `DPGF_EMBEDDING_QUANTIZATION` | `1` | Active la quantification dynamique CPU (`0` pour desactiver) |
| `PORT` | `8000` | Port du serveur (via `start.sh`) |
