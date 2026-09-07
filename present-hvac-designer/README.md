# PRESENT HVAC DESIGNER

Application de présentations techniques haut de gamme pour bureaux
d'études CVC, Plomberie, Désenfumage et conception-réalisation : appels
d'offres, soutenances, dossiers de conception, revues de projet — avec
bibliothèque métier intégrée et assistant IA de rédaction/mise en page.

Documentation complète : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
[`docs/UML.md`](docs/UML.md) · [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) ·
[`docs/ROADMAP.md`](docs/ROADMAP.md).

## Démarrage rapide

```bash
npm install
cp .env.example .env.local   # optionnel pour le MVP — voir ci-dessous
npm run dev
```

Ouvrir http://localhost:3000. **Aucune base de données n'est requise** :
l'éditeur fonctionne entièrement en local (état persisté dans le
`localStorage` du navigateur). Pour activer les fonctions IA (rédaction,
génération de slides, synoptiques), renseignez `ANTHROPIC_API_KEY` dans
`.env.local` — sans clé, ces fonctions affichent une erreur explicite mais
n'empêchent pas d'utiliser le reste de l'éditeur.

## Fonctionnalités du MVP

- **Éditeur canvas** 3 zones (bibliothèque métier / canvas / propriétés +
  IA), drag & drop, magnétisme, guides d'alignement, grille, undo/redo.
- **Bibliothèque métier CVC/Plomberie** : CTA, Ventilation, Hydraulique,
  Plomberie, Désenfumage, Énergie (24 équipements schématiques).
- **5 templates métier** : Soutenance AO, Conception-réalisation,
  Réhabilitation, Offre commerciale, Note méthodologique.
- **Assistant IA de rédaction** : 4 versions (courte, soutenance,
  commerciale, impact) à partir d'un texte technique collé.
- **Assistant IA de structuration** : transforme un CCTP/notice en plan de
  présentation complet (titres, sous-titres, puces, suggestion visuelle).
- **Générateur de synoptique** : décrivez une installation en une phrase,
  le synoptique hydraulique/aéraulique est généré et positionné
  automatiquement.
- **Assistants métier** : calculs de pré-dimensionnement CTA / ECS / PAC.
- **Exports** : PPTX modifiable, PDF haute résolution, PNG.

## Scripts

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` / `npm run start` | Build & exécution production |
| `npm run typecheck` | Vérification TypeScript stricte |
| `npm run db:generate` | Génère le client Prisma |
| `npm run db:migrate` | Applique les migrations (nécessite `DATABASE_URL`) |
| `npm run db:seed` | Charge le jeu de données de démonstration |

## Stack

Next.js 14 (App Router) · TypeScript · TailwindCSS · Zustand · Prisma /
PostgreSQL (persistance serveur optionnelle, Phase 2) · Anthropic Claude
(moteur IA) · pptxgenjs / html-to-image / jsPDF (exports).

Voir [`docs/ROADMAP.md`](docs/ROADMAP.md) pour le plan de développement
MVP → Enterprise (auth, multi-utilisateur, bibliothèque visuelle
haute-fidélité, collaboration temps réel, SSO/SAML…).
