# Métré CVC / Plomberie

Outil de métré (calcul de quantités) à partir de plans PDF pour les lots
CVC et Plomberie : import de plans, étalonnage page par page, saisie de
mesures (linéaire, surface, volume, comptage), annotations, puis export
vers Excel (compatible `chiffrage_cvc.html`) ou PDF (plans annotés + tableaux).

## Utilisation

Le fichier à ouvrir (double-clic, aucune installation, fonctionne hors
ligne) est **`dist/metre_cvc_plb.html`**. C'est un fichier HTML unique et
autonome — pratique à copier sur une clé USB ou à emmener sur un chantier
sans connexion.

## Autre outil de ce dépôt

Ce dépôt héberge aussi **PRESENT HVAC DESIGNER**, un outil de présentations
techniques CVC/Plomberie (appels d'offres, soutenances, dossiers de
conception) — voir [`hvac_designer/README.md`](hvac_designer/README.md).
Même principe : fichier HTML unique et autonome
(`hvac_designer/dist/hvac_designer.html`), aucune installation requise.

## Organisation du dépôt

Le fichier `dist/metre_cvc_plb.html` fait plus de 2 Mo car il embarque ses
bibliothèques (SheetJS/XLSX, jsPDF, PDF.js + son worker). Pour que le
projet reste modifiable, le code source est séparé en fichiers normaux
sous `src/`, et un script d'assemblage reconstruit le fichier unique final :

```
src/
  index.html        # gabarit, avec des marqueurs BUILD:INCLUDE
  body.html          # markup de l'application (barre latérale, canvas, panneau, modales)
  css/style.css      # styles
  js/app.js          # logique applicative (état, dessin, tableaux, exports, sauvegarde)
  vendor/            # bibliothèques tierces, non modifiées
    xlsx.js
    jspdf.js
    pdf.js
    pdf.worker.js
scripts/build.js      # assemble src/ -> dist/metre_cvc_plb.html
dist/metre_cvc_plb.html  # fichier livré, généré — ne pas éditer directement
```

### Modifier l'application

1. Éditer les fichiers utiles sous `src/` (le plus souvent `src/js/app.js`,
   `src/css/style.css` ou `src/body.html`).
2. Reconstruire le fichier final :
   ```
   npm run build
   # ou directement :
   node scripts/build.js
   ```
3. Ouvrir `dist/metre_cvc_plb.html` dans un navigateur pour vérifier.

Le script `scripts/build.js` n'a aucune dépendance (juste `node`), pour
pouvoir reconstruire le fichier sans installation particulière.

`dist/metre_cvc_plb.html` reste identique bit-à-bit (hors mise en forme
mineure) au fichier livré à l'origine ; seule l'organisation du code source
a changé.

## Améliorations apportées

Par rapport à la version initiale (fichier unique de ~2,2 Mo) :

**Fiabilité**
- Une confirmation est désormais demandée avant de charger un projet
  (`.json`) ou de restaurer la sauvegarde automatique, si des mesures ou
  annotations non enregistrées existent déjà — pour éviter d'écraser une
  saisie en cours par erreur.
- L'étalonnage refuse maintenant un segment de longueur nulle (les deux
  points cliqués au même endroit), au lieu d'enregistrer une échelle
  invalide (division par zéro) qui aurait faussé silencieusement toutes
  les mesures de la page.
- Les chapitres ajoutés manuellement (« + Ajouter un chapitre ») sont
  désormais inclus dans la sauvegarde de projet et l'autosave — ils
  n'étaient auparavant conservés que s'ils avaient déjà au moins une
  mesure associée.
- L'avertissement « zoom limité » (plans au format très grand) ne
  s'affiche plus qu'une fois par page au lieu de réapparaître à chaque
  zoom/changement de page.
- Le bloc « Dossier de travail » (enregistrement direct des plans/exports
  dans un dossier choisi) est masqué : bien que l'API correspondante soit
  détectée sous Edge, elle ne s'y comporte pas de façon fiable en
  pratique. L'application retombe entièrement sur le téléchargement
  classique, comme sur tout navigateur où cette API n'existe pas.
- Une confirmation du navigateur est désormais demandée avant de fermer
  l'onglet ou de quitter la page s'il reste des mesures ou annotations
  (l'autosave locale les couvre déjà, mais évite un export oublié).

**Ergonomie**
- Touche **Échap** : ferme la fenêtre modale ouverte, ou sinon annule le
  tracé/comptage en cours.
- Touche **Entrée** : valide directement les fenêtres d'étalonnage et de
  nouveau chapitre (le champ d'annotation reste inchangé : Entrée y fait
  un retour à la ligne, comme avant).
- Une annotation libre peut désormais être sélectionnée directement sur le
  plan (mode « Aucun ») et déplacée par glisser-déposer, sans repasser par
  la liste « Annotations » du panneau latéral. Un clic simple dessus ouvre
  aussi un petit menu Modifier/Supprimer. Fonctionne aussi au doigt sur
  tablette. Le déplacement est annulable (Ctrl+Z) comme les autres actions.
- La surbrillance (mesure survolée dans le tableau détail, annotation
  sélectionnée) utilise maintenant un halo à deux tons — contour sombre et
  trait vif — au lieu d'un simple halo blanc, qui se fondait dans le décor
  et devenait invisible sur les plans à fond blanc.
- Le choix de couleur (mesures, comptages) passe de 6 à 24 teintes bien
  réparties, complétées par une pastille « Autre couleur » en dégradé
  arc-en-ciel qui ouvre le sélecteur chromatique du système — n'importe
  quelle couleur reste accessible en un clic, en plus des 24 proposées.
- Le choix de forme des marqueurs de comptage passe de 5 à 10 (cercle,
  carré, triangle, losange, croix, plus, étoile, pentagone, hexagone,
  anneau), chacune avec une info-bulle donnant son nom pour lever toute
  ambiguïté visuelle sur les icônes les plus proches (croix/plus,
  pentagone/hexagone…).
- L'épaisseur de trait (linéaire/surface/volume) se règle maintenant par
  un curseur à glisser, avec la valeur affichée en direct et un aperçu du
  trait obtenu, au lieu de devoir saisir une valeur numérique.
- Le style de trait (linéaire/surface/volume) se choisit désormais entre
  plein, tirets et pointillé — pratique pour distinguer par exemple un
  réseau existant (pointillé) d'un réseau projeté (plein) sur un même plan.
  Pris en compte sur le plan comme dans l'export PDF.

**Organisation et gestion du métré**
- Sélection multiple dans le tableau détail (cases à cocher par ligne, ou
  une par chapitre) pour changer le chapitre ou supprimer plusieurs
  mesures d'un coup, au lieu de le faire une par une.
- Verrouillage d'un chapitre (icône 🔒/🔓 sur son en-tête) : protège ses
  mesures contre une modification/suppression accidentelle une fois
  vérifiées, et empêche d'y ajouter de nouvelles mesures tant qu'il reste
  verrouillé. N'affecte pas la couleur/forme (attributs globaux à la
  désignation) ni l'affichage (activer/désactiver reste possible).
- Panneau **Historique** (bouton dans l'en-tête) : liste les dernières
  actions avec leur libellé (« Ajout mesure : Tube », « Changement de
  couleur : Vanne »…), cliquable pour revenir directement à un point
  donné au lieu d'appuyer sur Ctrl+Z « à l'aveugle » plusieurs fois.
- Mini-carte de navigation (vignette en bas à droite du plan, visible dès
  qu'un plan est chargé) : cadre montrant la zone actuellement visible,
  cliquable/glissable pour se déplacer rapidement sur un grand plan zoomé.
- Désignations favorites : un bouton ★ dans le tableau détail marque une
  désignation ; une rangée de raccourcis apparaît alors dans le panneau
  de saisie pour la rappeler en un clic (avec son coefficient habituel),
  sans repasser par la liste déroulante ou la retaper.
- Modèles de poste : au-delà des favoris (qui ne rappellent que la
  désignation), un bouton « + Enregistrer comme modèle de poste » mémorise
  aussi l'unité et le coefficient sous un nom choisi — pratique quand une
  même désignation de base s'utilise avec plusieurs diamètres/coefficients.
- Cadrer la vue (icône 🎯) sur toutes les mesures d'un chapitre (en-tête
  du tableau détail) ou d'une désignation (à côté de chaque mesure) :
  recentre et dézoome si besoin pour que l'ensemble tienne dans la zone
  visible, sans naviguer mesure par mesure.
- Détection de mesures en double (bouton « ⚠ Doublons ») : repère les
  paires de même désignation dont les points sont très proches (double-
  clic accidentel probable) et propose d'aller voir chacune ; ne supprime
  rien automatiquement.
- Fusion de projets (bouton « 🔗 Fusionner un projet ») : ajoute un second
  fichier de sauvegarde (.json) au projet en cours au lieu de l'écraser —
  utile quand plusieurs personnes mesurent des zones différentes du même
  chantier et doivent recombiner leurs fichiers. Les ids sont régénérés
  pour éviter toute collision, les réglages déjà en place ne sont jamais
  écrasés, et les plans se rattachent par nom de fichier (sinon mis en
  attente de réimport, comme au chargement normal d'un projet).
- Masquer un chapitre (icône ●/○ sur son en-tête, déjà existant) est
  désormais bien respecté par l'export Excel : un chapitre désactivé en
  était exclu du plan et des tableaux mais restait presque toujours
  présent dans le fichier `.xlsx` exporté, ce qui est corrigé.
- Navigation clavier dans le tableau détail (flèches haut/bas) : parcourt
  les mesures affichées (dans l'ordre du tri courant, en ignorant les
  en-têtes de chapitre), centre la vue sur le plan et surligne la ligne
  courante — comme dans un tableur, sans repasser par la souris.
- Le style de trait (plein/tirets/pointillé) s'affiche maintenant en
  boutons pleine largeur avec aperçu net et libellé texte, au lieu d'un
  simple trait sans légende où tirets et pointillé se distinguaient mal.
- Thème clair/sombre (bouton ☀️/🌙 dans l'en-tête) : bascule toute
  l'interface (sombre par défaut, comme avant), préférence mémorisée
  dans ce navigateur. Les couleurs de tracé sur le plan restent fixes
  dans les deux thèmes, choisies pour rester lisibles sur n'importe quel
  fond de plan.
- La hauteur (outil Volume) n'est plus un champ permanent du panneau :
  elle est désormais demandée dans une petite fenêtre à chaque sélection
  de l'outil (préremplie avec la dernière hauteur du niveau), et reste
  modifiable après coup directement dans le tableau détail (indicateur
  « h=X m ✎ » sous la quantité d'une mesure Volume), avec recalcul
  automatique de la quantité.

**Qualité de code**
- Séparation des bibliothèques tierces, du CSS et de la logique
  applicative en fichiers distincts et lisibles (voir ci-dessus), avec un
  script d'assemblage pour reconstruire le fichier unique livré.
- Suppression d'une variable de comptage inutilisée dans le récapitulatif.
- Rendu du tableau détail optimisé pour les gros projets (plusieurs
  centaines de mesures) : les interactions (icônes, cases à cocher, clic
  sur une ligne) passent désormais par une délégation d'événements unique
  posée une fois pour toutes, au lieu d'une douzaine de recherches et de
  réattachements d'écouteurs à chaque reconstruction du tableau ; les
  lignes sont aussi insérées en un seul bloc (`DocumentFragment`) plutôt
  qu'une par une.
