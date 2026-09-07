# Design système — PRESENT HVAC DESIGNER

Objectif : un rendu aussi premium que Canva/Pitch/Beautiful.ai, spécialisé
pour les livrables de bureau d'études CVC/Plomberie (précision technique,
sobriété, lisibilité en soutenance).

## Principes

1. **Sobriété technique avant tout** — pas de décoration gratuite ; la
   couleur porte du sens (catégorie métier, statut, hiérarchie).
2. **Une seule accroche par slide** — un titre court, un message.
3. **Iconographie métier cohérente** — trait unique (stroke 1.5px),
   jamais mélangée à des pictogrammes génériques.
4. **Contraste avant tout** — testé clair/sombre, jamais de texte gris sur
   gris.
5. **Grille 8px** — tout alignement (position, espacement, taille de
   police) est un multiple de 4 ou 8px.

## Couleurs (tokens CSS — `src/app/globals.css`)

| Token | Clair | Sombre | Usage |
|---|---|---|---|
| `--background` | `#F7F9FB` | `#0B1220` | fond d'application |
| `--card` | `#FFFFFF` | `#131B2B` | panneaux, cartes |
| `--foreground` | `#12181F` | `#F1F5F9` | texte principal |
| `--muted-foreground` | `#5B6B7C` | `#A6B3C2` | texte secondaire |
| `--primary` | `#0B5FFF` | `#3D82FF` | actions, sélection, accents |
| `--accent` | `#00C2A8` | `#1FE0C4` | guides d'alignement, succès |
| `--destructive` | `#DC2626` | `#F16565` | suppression, erreurs |

La **charte graphique client** (`BrandKit` — logo, couleurs, polices) vient
surcharger `colorPrimary/colorSecondary/colorAccent/fontHeading/fontBody`
au niveau de chaque présentation (`PresentationTheme`), sans toucher aux
tokens d'interface de l'éditeur lui-même.

## Couleurs de la bibliothèque métier

Chaque catégorie a une couleur d'identification stable dans la sidebar
(`src/lib/hvac-library/catalog.ts`) :

| Catégorie | Couleur |
|---|---|
| CTA | `#0B5FFF` (bleu primaire) |
| Ventilation | `#0EA5E9` (bleu ciel) |
| Hydraulique | `#F97316` (orange — eau chaude) |
| Plomberie | `#22C55E` (vert) |
| Désenfumage | `#EF4444` (rouge — sécurité incendie) |
| Énergie | `#A855F7` (violet) |

## Typographie

- Police d'interface : **Inter** (system-ui en repli).
- Titres de slide : 28–36px / 700 / `colorSecondary`.
- Sous-titres : 15–17px / 500–600 / `colorPrimary`.
- Corps de texte : 14–16px / 400 / gris foncé, interligne 1.5–1.6.
- Version « impact » (chiffre clé) : 22–28px / 800, toujours seule sur son
  bloc, jamais noyée dans un paragraphe.

## Grille du canvas

- Format de base : **1280 × 720px** (ratio 16:9), export PPTX 13.33″×7.5″.
- Marges de sécurité : 64px (haut/bas/gauche/droite).
- Zone de titre : 64–134px.
- Zone de contenu : à partir de 180px.
- Grille de fond : pas de 20px, magnétisme actif par défaut
  (`src/lib/canvas/snapping.ts`), désactivable via le bouton « Grille » de
  la barre d'outils.

## Composants d'interface

- **Boutons** : 3 variantes (`default` primaire, `outline`, `ghost`) +
  `destructive` pour les actions irréversibles. Hauteur standard 36px
  (`h-9`), 32px en contexte dense (panneaux).
- **Panneaux** (Card) : fond `--card`, bordure 1px `--border`, ombre légère
  (`shadow-panel`), rayon 10px.
- **Canvas** : ombre portée marquée (`shadow-canvas`) pour le détacher du
  fond gris clair de l'espace de travail, à la manière de Canva/Figma.
- **Bibliothèque métier** : grille 2 colonnes de vignettes 
  icône + libellé, drag natif HTML5 (`draggable`), état de survol avec
  bordure `primary/50`.

## Iconographie CVC/Plomberie

- Style trait unique 24×24, `strokeWidth=1.5`, coins arrondis
  (`src/lib/hvac-library/icons.tsx`).
- Une icône = un objet métier stable (`iconKey`), réutilisée à l'identique
  dans la sidebar, sur le canvas et dans les synoptiques générés par l'IA.
- Le champ `iconKey` est un contrat d'interface : il permet de brancher, en
  Phase 2, des assets réels (PNG transparent HD, SVG vectoriel détaillé,
  vue isométrique, export 3D tournant) sans changer le modèle de données
  ni le code des composants qui les consomment.

## Thème clair / sombre

Bascule via classe `.dark` sur `<html>` (`ThemeToggle.tsx`), préférence
mémorisée en `localStorage`. Tous les tokens de couleur sont définis en HSL
CSS variables pour permettre une bascule instantanée sans reflow de
palette Tailwind.

## Export & fidélité visuelle

- **PDF/PNG** : capture DOM 1:1 de ce qui est affiché (fidélité pixel
  garantie, y compris synoptiques et icônes vectorielles).
- **PPTX** : reconstruction native des objets (texte, formes, tableaux,
  images) pour rester **modifiable** dans PowerPoint — voir
  `docs/ARCHITECTURE.md` §6 pour les limites actuelles sur les objets
  complexes (synoptique, graphique).
