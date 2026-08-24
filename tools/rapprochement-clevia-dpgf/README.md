# Rapprochement automatisé CLEVIA → DPGF

Outil qui exécute, sur le fichier Excel réel, le rapprochement décrit
dans le cahier des charges (onglet source `CLEVIA` → onglet cible
`DPGF`), sans les limites de taille d'une conversation. Conçu pour
traiter en quelques secondes des bordereaux de 15 000+ lignes côté
CLEVIA et plusieurs milliers de lignes côté DPGF.

Deux versions équivalentes, au choix :

- **Version HTML (navigateur, sans installation)** : voir
  [`web/README.md`](web/README.md). Ouvrir
  [`web/dist/rapprochement_clevia_dpgf.html`](web/dist/rapprochement_clevia_dpgf.html)
  dans un navigateur, déposer le classeur, cliquer sur "Lancer le
  rapprochement" — tout se fait localement, rien n'est envoyé sur un
  serveur. **Recommandé pour un usage ponctuel/non technique.**
- **Version ligne de commande (Python)** : décrite ci-dessous. Utile
  pour l'automatisation ou l'intégration dans un pipeline.

Les deux versions implémentent exactement la même logique (même
algorithme de rapprochement, mêmes règles de mise en forme) et sont
testées de façon croisée (le fichier produit par la version HTML a été
vérifié avec `openpyxl`, la bibliothèque utilisée par la version
Python).

## Pourquoi ce script plutôt qu'un traitement manuel ligne par ligne

Un rapprochement ligne par ligne effectué "à la main" (ou ligne par
ligne dans une conversation) sur un classeur de cette taille dépasse
rapidement les limites d'exécution disponibles. Ce script réalise
exactement le même traitement, mais en code exécuté directement sur le
fichier :

- lecture native du classeur avec `openpyxl` (formules, styles,
  largeurs de colonnes, fusions de cellules, filtres, volets figés,
  regroupements de lignes) ;
- algorithmique en un seul passage (complexité linéaire dans le nombre
  de lignes), donc pas de ralentissement quadratique même avec des
  milliers de lignes à insérer ;
- aucune limite de "longueur de réponse" puisqu'il n'y a pas de
  génération de texte : le résultat est un fichier `.xlsx`.

## Version ligne de commande (Python)

### Installation

```bash
cd tools/rapprochement-clevia-dpgf
python3 -m pip install -r requirements.txt
```

### Utilisation

```bash
python3 rapprocher_clevia_dpgf.py MonClasseur.xlsx -o DPGF_RAPPROCHEMENT_FINAL.xlsx
```

Par défaut, le script suppose :

- onglet source `CLEVIA` : désignation en colonne `B`, quantité en
  colonne `D`, prix unitaire en colonne `E`, en-tête en ligne 1 ;
- onglet cible `DPGF` : désignation en colonne `E`, quantité en
  colonne `P`, prix unitaire en colonne `Q`, en-tête en ligne 1 ;
- génère un onglet `Rapport_Ecarts` ;
- écrit le résultat dans `DPGF_RAPPROCHEMENT_FINAL.xlsx`.

Toutes ces valeurs sont modifiables en ligne de commande, par exemple :

```bash
python3 rapprocher_clevia_dpgf.py MonClasseur.xlsx \
  --source-sheet CLEVIA --target-sheet DPGF \
  --source-col-designation B --source-col-quantite D --source-col-prix E \
  --target-col-designation E --target-col-quantite P --target-col-prix Q \
  --source-header-row 1 --target-header-row 1 \
  --report-sheet Rapport_Ecarts \
  --context-columns F,G,H,I \
  -o DPGF_RAPPROCHEMENT_FINAL.xlsx
```

Voir `python3 rapprocher_clevia_dpgf.py --help` pour la liste complète
des options.

## Ce que fait le script (conforme au cahier des charges)

1. **Normalisation** avant comparaison : suppression des espaces en
   début/fin, réduction des espaces multiples, insensibilité à la
   casse, suppression des caractères invisibles (contrôle, format,
   espaces insécables...).
2. **Rapprochement** en parcourant l'intégralité des lignes CLEVIA dans
   leur ordre d'origine, avec recherche de la désignation normalisée
   correspondante dans DPGF.
3. **Mise à jour des lignes existantes** : colonnes quantité et prix
   unitaire écrasées avec les valeurs CLEVIA ; la désignation existante
   n'est pas réécrite (seules P et Q sont mises à jour, conformément au
   cahier des charges).
4. **Insertion des lignes manquantes** à l'emplacement le plus cohérent
   (immédiatement après la dernière ligne DPGF rapprochée, pour
   respecter l'ordre du bordereau CLEVIA), avec :
   - copie du style (police, bordures, remplissage, format numérique,
     alignement) de la ligne voisine ;
   - copie et adaptation (`openpyxl.formula.translate.Translator`) des
     formules "ligne à ligne" présentes sur la ligne voisine (ex.
     `=P12*Q12`) ;
   - mise en évidence en rouge (police rouge + fond rouge clair) de
     toute la ligne ajoutée.
5. **Aucune suppression** de ligne existante : le script ne fait que
   lire les lignes DPGF d'origine et les reproduire (éventuellement mises
   à jour) à leur nouvelle position.
6. **Décalage des formules existantes** (sous-totaux, totaux) qui
   référencent des lignes DPGF ayant changé de position, y compris
   l'élargissement automatique des plages qui englobent une insertion
   (ex. `=SUM(P10:P20)` avec 3 lignes insérées dans cette plage devient
   `=SUM(P10:P23)`). Les références vers d'autres feuilles ne sont pas
   modifiées, sauf si elles pointent explicitement vers l'onglet DPGF.
7. **Gestion des doublons** : quand plusieurs lignes DPGF partagent la
   même désignation normalisée, la ligne retenue est celle qui respecte
   l'ordre du bordereau (la plus proche, dans l'ordre, de la dernière
   ligne déjà rapprochée) ; chaque ambiguïté est tracée dans le rapport.
8. **Onglet `Rapport_Ecarts`** généré automatiquement avec :
   - nombre total de lignes analysées et de désignations source ;
   - nombre de lignes mises à jour / ajoutées / non retrouvées ;
   - liste détaillée des lignes mises à jour et des lignes ajoutées
     (ligne CLEVIA, désignation, quantité, prix, ligne DPGF finale,
     colonnes de contexte) ;
   - liste des doublons détectés avec justification et emplacement.
9. **Colonnes de contexte** (option `--context-columns`, défaut
   `F,G,H,I`) : ces colonnes DPGF (unité, lot, chapitre, code
   article...) sont recopiées telles quelles depuis la ligne voisine
   sur chaque ligne insérée (au lieu d'être laissées vides), et leurs
   valeurs sont reprises dans l'onglet `Rapport_Ecarts` (pour les
   lignes mises à jour comme pour les lignes ajoutées), afin de
   permettre une comparaison visuelle complète entre CLEVIA et DPGF.
10. **Conservation** des largeurs de colonnes, hauteurs de ligne,
    fusions de cellules, volets figés, filtre automatique et niveaux
    de regroupement de lignes.

## Limites connues (best effort)

Le décalage automatique des formules et des métadonnées de feuille est
fondé sur une analyse par expression régulière des références de
cellules (`P10`, `$P$10`, `DPGF!P10:P20`...). Ce mécanisme couvre les
cas usuels d'un bordereau de prix (sous-totaux, totaux, formules
`quantité × prix unitaire`), mais certains constructions Excel avancées
ne sont **pas** prises en charge automatiquement et nécessitent une
vérification manuelle après traitement :

- fonctions dynamiques (`OFFSET`, `INDIRECT`...) ;
- plages nommées (*named ranges*) ;
- références 3D entre plusieurs feuilles ;
- mise en forme conditionnelle et validations de données (non migrées) ;
- images/objets ancrés sur des lignes.

Il est donc recommandé, après exécution, de vérifier rapidement les
lignes de sous-total/total du fichier `DPGF_RAPPROCHEMENT_FINAL.xlsx`
avant diffusion.

## Tests

Un test de bout en bout, avec un classeur synthétique représentatif
(formules ligne à ligne, sous-total, doublon de désignation,
désignations absentes), vérifie l'ensemble du comportement :

```bash
python3 tests/test_rapprochement.py
```
