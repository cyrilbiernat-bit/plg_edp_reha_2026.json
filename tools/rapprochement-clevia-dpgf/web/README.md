# Rapprochement CLEVIA → DPGF — version HTML (navigateur)

Version 100% navigateur du script de rapprochement Python
(`../rapprocher_clevia_dpgf.py`) : un unique fichier HTML, sans
installation ni serveur, à ouvrir en double-cliquant.

## Utilisation

Ouvrez **`dist/rapprochement_clevia_dpgf.html`** dans un navigateur
(Chrome, Edge, Firefox...). Fonctionne hors ligne, aucune donnée n'est
envoyée sur un serveur : tout le traitement se fait localement dans le
navigateur (JavaScript).

1. Déposez ou choisissez le classeur Excel (contenant les onglets
   `CLEVIA` et `DPGF`).
2. Vérifiez/ajustez si besoin les options avancées (noms d'onglets,
   colonnes, lignes d'en-tête, colonnes de contexte, nom du fichier de
   sortie). Les « colonnes de contexte » (F, G, H, I par défaut) sont
   des colonnes DPGF additionnelles (unité, lot, chapitre, code
   article...) qui sont recopiées depuis la ligne voisine sur chaque
   ligne insérée et reprises dans le rapport, pour permettre la
   comparaison visuelle entre CLEVIA et DPGF.
3. Cliquez sur **Lancer le rapprochement**.
4. Le fichier `DPGF_RAPPROCHEMENT_FINAL.xlsx` (ou le nom choisi) se
   télécharge automatiquement ; le bouton "Télécharger le résultat"
   permet de le retélécharger si besoin.

Le journal de traitement et les compteurs (lignes mises à jour,
ajoutées, doublons détectés) s'affichent directement dans la page.

## Organisation du dossier

```
web/
  src/
    index.html        # gabarit, avec des marqueurs BUILD:INCLUDE
    body.html          # markup de la page (formulaire, journal, résultats)
    css/style.css       # styles
    js/reconciliation.js  # moteur de rapprochement (sans dépendance au DOM)
    js/app.js            # glue DOM (upload, options, lancement, téléchargement)
  vendor/
    xlsx.bundle.js      # SheetJS + écriture des styles (xlsx-js-style), non modifié
  scripts/build.js       # assemble src/ -> dist/rapprochement_clevia_dpgf.html
  dist/rapprochement_clevia_dpgf.html  # fichier livré, généré — ne pas éditer directement
  tests/test_reconciliation.js         # test de bout en bout (Node)
```

### Pourquoi `xlsx-js-style` et pas le `xlsx.js` du reste du dépôt ?

La version communautaire officielle de SheetJS (utilisée par l'outil de
métré principal de ce dépôt) sait **lire** les styles de cellule mais pas
les **écrire** (fonctionnalité réservée à SheetJS Pro). Or le cahier des
charges impose de conserver les bordures/formats et de colorer les
lignes ajoutées en rouge : il faut donc pouvoir écrire des styles. Ce
dossier vendorise donc `xlsx-js-style` (fork communautaire de SheetJS
ajoutant l'écriture de styles de base : police, remplissage, bordures,
alignement, format numérique), utilisé uniquement par cet outil.

### Modifier l'outil

1. Éditer les fichiers utiles sous `src/`.
2. Reconstruire le fichier final :
   ```bash
   node scripts/build.js
   ```
3. Ouvrir `dist/rapprochement_clevia_dpgf.html` dans un navigateur pour
   vérifier.

### Tests

Le moteur de rapprochement (`src/js/reconciliation.js`) ne dépend pas du
DOM ; il est testé avec Node dans un bac à sable qui imite un navigateur
(pas de `require`/`module` visibles depuis le code testé, pour être sûr
qu'il se comporte comme dans la vraie page) :

```bash
node tests/test_reconciliation.js
```

## Limites connues

Les mêmes limites que la version Python s'appliquent (voir
`../README.md`) : décalage de formules fondé sur une analyse par
expression régulière (pas de support des fonctions dynamiques, plages
nommées, références 3D), et non-migration de la mise en forme
conditionnelle, des validations de données et des objets/images ancrés.
Les volets figés (`freeze panes`) ne sont pas non plus conservés dans
cette version navigateur (la bibliothèque vendorisée ne les expose pas
de façon fiable en lecture/écriture) ; les autres éléments (largeurs de
colonnes, hauteurs de ligne, fusions de cellules, filtre automatique)
sont conservés.
