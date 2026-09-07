# Plan de développement — MVP → Enterprise

## Phase 0 — MVP (livré dans ce commit)

Objectif : valider l'expérience d'édition complète sans dépendance
d'infrastructure lourde.

- [x] Éditeur canvas 3 zones (bibliothèque / canvas / propriétés+IA) +
      barre d'outils, thème clair/sombre.
- [x] Drag & drop de la bibliothèque métier CVC/Plomberie (6 catégories,
      24 équipements), insertion texte/forme/tableau.
- [x] Déplacement, redimensionnement, magnétisme (grille + bords/centres),
      guides d'alignement, undo/redo, z-index.
- [x] Multi-slides (ajout, duplication, suppression, réordonnancement via
      la bandeau de vignettes).
- [x] 5 templates de présentation métier (Soutenance AO,
      Conception-réalisation, Réhabilitation, Offre commerciale, Note
      méthodologique).
- [x] Moteur IA de rédaction (4 versions : courte / soutenance /
      commerciale / impact).
- [x] Moteur IA de structuration de document (CCTP/notice → plan de
      slides).
- [x] Générateur de synoptique par prompt libre (positionnement
      automatique par layering topologique).
- [x] Assistants métier CTA / ECS / PAC (calculs de pré-dimensionnement +
      insertion du résultat sur la slide).
- [x] Export PPTX modifiable, export PDF/PNG haute résolution.
- [x] Persistance locale (localStorage) multi-présentations — zéro
      infrastructure requise pour tester.
- [x] Schéma de données complet (Prisma/PostgreSQL) et routes API prêtes à
      être activées (`DATABASE_URL`).

**Non couvert en Phase 0** (volontairement, pour rester livrable) :
authentification, multi-utilisateur temps réel, bibliothèque d'assets
visuels haute-fidélité (PNG/3D réels), export PPTX natif des objets
complexes (synoptique/graphique), charte graphique appliquée
automatiquement depuis un logo uploadé.

## Phase 1 — Comptes & persistance serveur

- Authentification (NextAuth : email + SSO Google/Microsoft
  professionnel).
- Activation complète des routes `/api/presentations*` en base de
  production (migrations Prisma, `prisma migrate deploy`).
- Upload de logo + extraction automatique de palette (charte graphique
  `BrandKit`) appliquée à toutes les nouvelles présentations d'une
  organisation.
- Historique de versions d'une présentation (snapshots serveur, au-delà de
  l'undo/redo local).
- Multi-provider IA : bascule GPT / Mistral via `AI_PROVIDER`, fallback
  automatique en cas d'indisponibilité d'un fournisseur.

## Phase 2 — Bibliothèque métier haute-fidélité & exports avancés

- Remplacement progressif des icônes schématiques par des assets réels
  par équipement : PNG transparent HD, SVG détaillé, vue isométrique, vue
  3D (glTF ou rendu tourné) — le champ `LibraryItem.iconKey` /
  `svgUrl/pngUrl/isoUrl/view3dUrl` du schéma est déjà prêt à les recevoir.
- Rendu PPTX natif des synoptiques et graphiques (formes + connecteurs
  réels au lieu du placeholder MVP) via génération vectorielle côté
  serveur.
- Export serveur haute-fidélité (Playwright headless) indépendant du
  navigateur client, pour des PDF strictement identiques quel que soit le
  poste utilisateur.
- Export « post LinkedIn » avec mise en page dédiée (carré, texte
  d'accroche généré par IA).
- Fonction « Améliorer la slide » (IA de design) : réalignement
  automatique, harmonisation des couleurs selon le BrandKit, suggestion
  d'infographies.

## Phase 3 — Collaboration temps réel & organisation

- Édition collaborative multi-utilisateur (CRDT/WebSocket) sur une même
  présentation.
- Commentaires et revue de slides (workflow de validation avant
  soutenance).
- Bibliothèque d'assets personnalisée par organisation (upload de schémas,
  logos partenaires, photos chantier) avec `LibraryItem.isCustom`.
- Recherche full-text dans les présentations d'un projet.

## Phase 4 — Enterprise

- SSO/SAML, gestion fine des rôles (`OWNER/ADMIN/ENGINEER/VIEWER`),
  audit log.
- Multi-organisation / multi-agence avec chartes graphiques dédiées par
  filiale.
- API publique (webhooks, intégration ERP/GED du bureau d'études).
- SLA export (file d'attente asynchrone pour les très gros documents,
  `Export.status`), notifications par email à la fin de génération.
- Conformité (RGPD, hébergement européen, chiffrement au repos), export/
  suppression de données à la demande.
- Tableau de bord d'usage par agence (nombre de présentations, taux de
  réutilisation des templates, temps moyen de production).

## Indicateurs de succès

- Temps de production d'une présentation de soutenance AO : diviser par 3
  à 5 par rapport à un cycle PowerPoint manuel classique.
- Taux de réutilisation des templates et de la bibliothèque métier > 80 %
  du contenu visuel d'une présentation type.
- Adoption : un chargé d'affaires doit pouvoir produire une première
  présentation exploitable en moins de 15 minutes sans formation.
