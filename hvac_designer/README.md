# PRESENT HVAC DESIGNER

Outil de présentations techniques haut de gamme pour bureaux d'études CVC,
Plomberie, Désenfumage et conception-réalisation : appels d'offres,
soutenances, dossiers de conception, revues de projet.

## Utilisation

Le fichier à ouvrir (double-clic, aucune installation, fonctionne hors
ligne) est **`dist/hvac_designer.html`**. C'est un fichier HTML unique et
autonome — pas de compte, pas de serveur, pas de connexion internet
requise — pratique à copier sur une clé USB ou à emmener en clientèle.
L'état de travail (présentations créées) est sauvegardé automatiquement
dans le navigateur (`localStorage`).

## Fonctionnalités

- **Éditeur canvas** 3 zones (bibliothèque métiers / canvas / propriétés +
  assistants) avec glisser-déposer, magnétisme (grille + alignement sur
  les autres éléments), guides visuels, undo/redo, thème clair/sombre.
- **Bibliothèque métier CVC/Plomberie** : CTA, Ventilation, Hydraulique,
  Plomberie, Désenfumage, Énergie (24 équipements, icônes vectorielles).
- **5 templates** : Soutenance AO, Conception-réalisation, Réhabilitation,
  Offre commerciale, Note méthodologique.
- **Éléments** : texte, formes (rectangle/ellipse/ligne/flèche), tableaux,
  images (import local), icônes métier — déplacement, redimensionnement,
  couleurs, tout modifiable via le panneau Propriétés.
- **Assistants métier** : calculs de pré-dimensionnement CTA (récupération
  sur air extrait), ECS (besoin/puissance), PAC (débit/puissance
  électrique), avec insertion directe du résultat sur la slide.
- **Exports** : PPTX totalement modifiable (texte, formes, tableaux,
  images natifs), PDF haute résolution, PNG haute résolution — générés
  entièrement côté navigateur (aucune donnée n'est envoyée où que ce soit).

## Ce que cet outil ne fait pas (volontairement)

Pas de fonctions IA (rédaction assistée, génération de slides depuis un
CCTP, génération de synoptique par prompt) : ces fonctions nécessiteraient
un appel réseau vers un fournisseur d'IA, incompatible avec la promesse
« fichier autonome, aucune dépendance réseau » de cet outil. Pas de compte,
pas de collaboration multi-utilisateur, pas de charte graphique importée
automatiquement depuis un logo.

## Organisation du dépôt

Comme pour l'outil de métré CVC/Plomberie (`../src`, `../dist`), le code
source est séparé en fichiers normaux sous `src/`, assemblé par
`scripts/build.js` en un fichier unique final :

```
src/
  index.html          # gabarit, avec des marqueurs BUILD:INCLUDE
  body.html            # markup de l'application (dashboard + éditeur)
  css/style.css        # styles (thème clair/sombre)
  js/app.js             # logique applicative (état, canvas, exports)
  vendor/               # bibliothèques tierces, non modifiées
    jspdf.js             # export PDF
    pptxgen.bundle.js    # export PPTX
scripts/build.js       # assemble src/ -> dist/hvac_designer.html
dist/hvac_designer.html  # fichier livré, généré — ne pas éditer directement
```

### Modifier l'application

1. Éditer les fichiers utiles sous `src/` (le plus souvent `src/js/app.js`
   ou `src/css/style.css`).
2. Reconstruire le fichier final :
   ```
   npm run build
   # ou directement :
   node scripts/build.js
   ```
3. Ouvrir `dist/hvac_designer.html` dans un navigateur pour vérifier.

`scripts/build.js` n'a aucune dépendance (juste `node`), pour pouvoir
reconstruire le fichier sans installation particulière.

## Notes techniques

- **Rendu des exports PNG/PDF** : un moteur de dessin Canvas 2D dédié
  (`drawTextElement`, `drawShapeElement`, `drawIconElement`,
  `drawTableElement`, `drawImageElement` dans `app.js`) reproduit chaque
  élément de la slide directement avec l'API Canvas, plutôt que de passer
  par la technique usuelle « SVG `<foreignObject>` + `drawImage` » :
  Chrome marque en effet « tainted » (non exportable) tout canvas ayant
  reçu une image SVG contenant un `<foreignObject>`, même pour un contenu
  100 % local sans aucune ressource externe. Le rendu Canvas natif évite
  cette limitation.
- **Export PPTX** via PptxGenJS (vendorisé, `src/vendor/pptxgen.bundle.js`) —
  génère des objets PowerPoint natifs (texte, formes, tableaux, images)
  réellement modifiables ; les icônes métier sont exportées en PPTX comme
  un bloc identifié (couleur + libellé), leur rendu vectoriel fidèle
  restant garanti par les exports PNG/PDF.
- **Persistance** : `localStorage`, une entrée d'index
  (`phd:index`) + un document JSON complet par présentation
  (`phd:presentation:<id>`).
