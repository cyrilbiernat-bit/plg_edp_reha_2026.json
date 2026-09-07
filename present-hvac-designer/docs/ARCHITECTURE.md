# Architecture logicielle — PRESENT HVAC DESIGNER

## 1. Vue d'ensemble

PRESENT HVAC DESIGNER est une application web (SaaS) permettant aux
ingénieurs et chargés d'affaires CVC / Plomberie / Désenfumage de produire
des présentations techniques haut de gamme (appels d'offres, soutenances,
dossiers de conception) avec une bibliothèque métier intégrée et un moteur
IA de rédaction et de mise en page.

```
┌─────────────────────────────────────────────────────────────────────┐
│                              Navigateur                              │
│  ┌───────────────┐  ┌───────────────────┐  ┌───────────────────┐    │
│  │ LibrarySidebar│  │       Canvas       │  │ PropertiesPanel /  │   │
│  │ (bibliothèque │  │ (slide, drag&drop, │  │ AIPanel (rédaction,│   │
│  │  CVC/Plomb.)  │  │  snapping, guides) │  │  slides, synoptique│   │
│  └───────────────┘  └───────────────────┘  │  assistants métier)│   │
│                                              └───────────────────┘   │
│                    Zustand store (état canvas, historique undo/redo) │
│                    localStorage (persistance MVP sans backend)       │
└───────────────────────────────┬───────────────────────────────────┘
                                 │ fetch (JSON)
┌───────────────────────────────▼───────────────────────────────────┐
│                     Next.js App Router (API Routes)                 │
│  /api/ai/rewrite          → réécriture 4 versions (Claude)          │
│  /api/ai/generate-slides  → structuration CCTP → plan de slides     │
│  /api/ai/synoptic         → génération synoptique hydraulique/aérau.│
│  /api/assistants          → calculs CTA / ECS / PAC                 │
│  /api/export/pptx         → génération PPTX (pptxgenjs)             │
│  /api/presentations[/:id] → persistance serveur (Prisma, Phase 2)   │
└───────────────────────────────┬───────────────────────────────────┘
                                 │
                  ┌──────────────┴───────────────┐
                  ▼                               ▼
         ┌─────────────────┐             ┌─────────────────┐
         │  Anthropic API   │             │   PostgreSQL     │
         │  (Claude, texte  │             │   (Prisma ORM)   │
         │   JSON structuré)│             │   Phase 2+        │
         └─────────────────┘             └─────────────────┘
```

## 2. Principe MVP : local-first, backend optionnel

Le MVP livré fonctionne **sans base de données** : l'état de la
présentation (slides, éléments, thème) vit dans un store Zustand côté
client et est persisté automatiquement dans `localStorage` du navigateur
(voir `src/lib/store/editor-store.ts`). Cela permet de livrer et tester
l'intégralité de l'expérience d'édition sans provisionner d'infrastructure.

Le schéma Prisma (`prisma/schema.prisma`) et les routes
`/api/presentations*` sont néanmoins pleinement fonctionnels dès qu'une
variable `DATABASE_URL` est renseignée (voir `.env.example`) — c'est le
chemin d'activation de la Phase 2 (multi-utilisateurs, historique serveur,
partage). Tant que `DATABASE_URL` est absente, ces routes répondent `501`
avec un message explicite plutôt que d'échouer silencieusement.

Seules les routes IA (`/api/ai/*`) nécessitent une clé (`ANTHROPIC_API_KEY`)
pour produire un résultat réel ; en son absence elles renvoient également
une erreur `501` explicite, affichée telle quelle dans le panneau IA.

## 3. Frontend

- **Next.js 14 (App Router) + TypeScript** — `src/app/*`
  - `/` — tableau de bord : galerie de templates, présentations récentes
    (`src/app/page.tsx`)
  - `/editor/[presentationId]` — éditeur principal
    (`src/app/editor/[presentationId]/page.tsx`)
- **TailwindCSS** — design tokens en variables CSS HSL (`src/app/globals.css`,
  `tailwind.config.ts`) pour un theming clair/sombre cohérent (voir
  `docs/DESIGN_SYSTEM.md`).
- **Composants UI de base** (`src/components/ui/*`) — Button, Card, Tabs,
  Input/Textarea, Label, Separator : implémentation Tailwind légère,
  volontairement sans dépendance Radix pour rester simple à auditer ;
  migration vers shadcn/ui (Radix) prévue en Phase 2 si des interactions
  plus riches (menus, popovers accessibles) sont nécessaires.
- **Éditeur canvas** (`src/components/editor/*`) :
  - `Canvas.tsx` — rendu de la slide active, gestion pointer-events pour
    déplacement/redimensionnement, drop de la bibliothèque, grille et
    guides d'alignement.
  - `SlideElementView.tsx` — rendu polymorphe par type d'élément
    (texte, image, icône métier, forme, tableau, synoptique, graphique)
    + poignées de redimensionnement.
  - `src/lib/canvas/snapping.ts` — magnétisme (grille + bords/centres des
    autres éléments et de la slide), avec calcul des lignes de guidage.
  - `LibrarySidebar.tsx` — bibliothèque métier CVC/Plomberie, drag HTML5.
  - `PropertiesPanel.tsx` — édition des propriétés de l'élément sélectionné.
  - `AIPanel.tsx` — 4 outils IA (rédaction, slides, synoptique, assistants).
  - `Toolbar.tsx` — undo/redo, zoom, grille, insertion rapide, exports.
- **État applicatif** — Zustand (`src/lib/store/editor-store.ts`) : modèle
  `PresentationModel` (voir `src/lib/types.ts`), historique undo/redo par
  snapshots, persistance localStorage multi-présentations (index +
  documents individuels).

## 4. Backend (API Routes Next.js, runtime Node.js)

| Route | Rôle | Dépendance |
|---|---|---|
| `POST /api/ai/rewrite` | 4 versions rédactionnelles d'un texte technique | `ANTHROPIC_API_KEY` |
| `POST /api/ai/generate-slides` | Structure un document (CCTP/notice) en plan de slides | `ANTHROPIC_API_KEY` |
| `POST /api/ai/synoptic` | Génère la topologie d'un synoptique à partir d'un prompt | `ANTHROPIC_API_KEY` |
| `POST /api/assistants` | Calculs de pré-dimensionnement CTA / ECS / PAC (déterministe, pas d'IA) | — |
| `POST /api/export/pptx` | Génère un fichier `.pptx` modifiable depuis le modèle JSON | — |
| `GET/POST /api/presentations` | Liste/création serveur (Phase 2) | `DATABASE_URL` |
| `GET/PATCH/DELETE /api/presentations/:id` | Lecture/mise à jour/suppression serveur (Phase 2) | `DATABASE_URL` |

Le moteur IA est isolé derrière `src/lib/ai/claude.ts` (`completeJson`),
une fonction unique qui appelle Claude et force une réponse JSON stricte.
Les prompts système sont centralisés et versionnés dans
`src/lib/ai/prompts.ts`. Ce point d'entrée unique permet, en Phase 2,
d'ajouter GPT/Mistral comme fournisseurs alternatifs (`AI_PROVIDER` dans
`.env.example`) sans toucher aux routes.

## 5. Base de données (PostgreSQL / Prisma)

Voir `prisma/schema.prisma` pour le détail complet. Résumé des entités :

- **Organization / User / BrandKit** — compte, rôles, charte graphique
  (logo, couleurs, polices) appliquée aux présentations.
- **Project / Presentation / Slide / SlideElement** — hiérarchie du
  contenu ; `SlideElement.props` est du JSON typé côté application
  (`src/lib/types.ts`) pour rester extensible sans migration à chaque
  nouveau type d'objet.
- **LibraryItem** — bibliothèque métier CVC/Plomberie (catalogue global +
  items personnalisés par organisation).
- **Template** — trames de présentation par catégorie (soutenance AO,
  conception-réalisation, réhabilitation…).
- **AssistantRun** — historique des calculs des assistants métier.
- **Export** — suivi asynchrone des exports (PPTX/PDF/PNG/LinkedIn) en
  Phase 2 (génération en file d'attente pour les gros documents).

Le mapping entre les lignes relationnelles et le `PresentationModel` JSON
utilisé par l'éditeur est centralisé dans
`src/lib/db/presentation-mapper.ts`.

## 6. Génération PPTX

`src/lib/export/pptx.ts` traduit le modèle interne (grille 1280×720 px,
16:9) vers des slides `pptxgenjs` en pouces. Chaque type d'élément a une
correspondance native PowerPoint (texte, forme, image, tableau) et reste
donc **totalement modifiable** dans PowerPoint/Keynote. Les types plus
complexes (icône métier, synoptique généré, graphique) sont exportés en
MVP comme un placeholder identifiable dans le PPTX — la fidélité visuelle
complète pour ces objets est garantie par les exports PDF/PNG (capture DOM
haute résolution, `src/lib/export/snapshot.ts`) ; leur rendu vectoriel
natif dans le PPTX (formes + texte réels plutôt qu'un rectangle) est
planifié en Phase 2 (voir `docs/ROADMAP.md`).

## 7. Arborescence du projet

```
present-hvac-designer/
├── prisma/
│   ├── schema.prisma          # modèle de données complet
│   └── seed.ts                # jeu de données de démonstration
├── docs/
│   ├── ARCHITECTURE.md
│   ├── UML.md
│   ├── DESIGN_SYSTEM.md
│   └── ROADMAP.md
├── src/
│   ├── app/
│   │   ├── page.tsx                        # tableau de bord
│   │   ├── layout.tsx / globals.css
│   │   ├── editor/[presentationId]/page.tsx
│   │   └── api/
│   │       ├── ai/{rewrite,generate-slides,synoptic}/route.ts
│   │       ├── assistants/route.ts
│   │       ├── export/pptx/route.ts
│   │       └── presentations/[[id]]/route.ts
│   ├── components/
│   │   ├── ui/                             # Button, Card, Tabs, Input…
│   │   └── editor/                         # Toolbar, Canvas, Sidebar…
│   └── lib/
│       ├── types.ts                        # modèle de données éditeur
│       ├── store/editor-store.ts           # état Zustand + persistance
│       ├── canvas/snapping.ts              # magnétisme & guides
│       ├── hvac-library/{catalog,icons}.tsx
│       ├── templates/catalog.ts
│       ├── ai/{claude,prompts,build-slides,layout-synoptic}.ts
│       ├── assistants/formulas.ts
│       ├── export/{pptx,snapshot}.ts
│       └── db/presentation-mapper.ts
├── package.json / tsconfig.json / tailwind.config.ts / next.config.mjs
└── .env.example
```

## 8. Sécurité & multi-tenant (Phase 2+)

- Authentification : NextAuth (email magic-link + SSO entreprise en
  Enterprise), session liée à `Organization`.
- Isolation stricte par `organizationId` sur toutes les requêtes Prisma
  (middleware Prisma ou vérification systématique dans chaque route).
- Clés IA gérées côté serveur uniquement (jamais exposées au client) —
  déjà le cas dans ce MVP (`ANTHROPIC_API_KEY` lu uniquement dans les
  routes API, jamais dans un composant `'use client'`).
