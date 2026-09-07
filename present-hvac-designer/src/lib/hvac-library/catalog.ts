// Catalogue de la bibliothèque métier CVC / Plomberie.
// Chaque entrée référence une icône schématique (voir icons.tsx) rendue en
// SVG — vectorielle, thémable (couleur d'accent), utilisable en vue 2D ou
// isométrique simplifiée. Les visuels PNG/3D "photo-réalistes" sont un
// chantier Phase 2 (voir docs/ROADMAP.md) : le champ `iconKey` est déjà prêt
// pour être remplacé par des assets réels sans changer le modèle de données.

export type LibraryCategoryKey =
  | 'CTA'
  | 'VENTILATION'
  | 'HYDRAULIQUE'
  | 'PLOMBERIE'
  | 'DESENFUMAGE'
  | 'ENERGIE';

export interface LibraryCategoryDef {
  key: LibraryCategoryKey;
  label: string;
  color: string; // accent de la catégorie dans la bibliothèque
}

export const LIBRARY_CATEGORIES: LibraryCategoryDef[] = [
  { key: 'CTA', label: 'CTA', color: '#0B5FFF' },
  { key: 'VENTILATION', label: 'Ventilation', color: '#0EA5E9' },
  { key: 'HYDRAULIQUE', label: 'Hydraulique', color: '#F97316' },
  { key: 'PLOMBERIE', label: 'Plomberie', color: '#22C55E' },
  { key: 'DESENFUMAGE', label: 'Désenfumage', color: '#EF4444' },
  { key: 'ENERGIE', label: 'Énergie', color: '#A855F7' },
];

export interface LibraryItemDef {
  key: string;
  category: LibraryCategoryKey;
  label: string;
  description: string;
  iconKey: string; // clé du composant SVG dans icons.tsx
  tags: string[];
}

export const HVAC_LIBRARY: LibraryItemDef[] = [
  // CTA
  { key: 'cta-double-flux', category: 'CTA', label: 'CTA double flux', description: "Centrale de traitement d'air double flux avec récupération d'énergie", iconKey: 'ahu', tags: ['cta', 'double flux', 'récupération'] },
  { key: 'cta-simple-flux', category: 'CTA', label: 'CTA simple flux', description: "Centrale de traitement d'air simple flux", iconKey: 'ahu', tags: ['cta', 'simple flux'] },
  { key: 'rooftop', category: 'CTA', label: 'Rooftop', description: 'Unité de toiture tout-en-un (traitement + production)', iconKey: 'rooftop', tags: ['rooftop', 'toiture'] },
  { key: 'echangeur-roue', category: 'CTA', label: 'Échangeur à roue', description: "Récupérateur rotatif haut rendement", iconKey: 'wheel', tags: ['échangeur', 'roue', 'récupération'] },
  { key: 'batterie-chaude', category: 'CTA', label: 'Batterie chaude', description: 'Batterie de chauffe eau chaude ou électrique', iconKey: 'coil-hot', tags: ['batterie', 'chaude'] },
  { key: 'batterie-froide', category: 'CTA', label: 'Batterie froide', description: 'Batterie froide à eau glacée ou détente directe', iconKey: 'coil-cold', tags: ['batterie', 'froide'] },

  // VENTILATION
  { key: 'reseau-gaines', category: 'VENTILATION', label: 'Réseau de gaines', description: 'Tronçon de gaine aéraulique circulaire ou rectangulaire', iconKey: 'duct', tags: ['gaine', 'réseau'] },
  { key: 'bouche', category: 'VENTILATION', label: 'Bouche', description: "Bouche de soufflage / extraction", iconKey: 'diffuser', tags: ['bouche', 'diffuseur'] },
  { key: 'registre', category: 'VENTILATION', label: 'Registre', description: "Registre d'équilibrage ou coupe-feu", iconKey: 'damper', tags: ['registre', 'équilibrage'] },
  { key: 'vav', category: 'VENTILATION', label: 'VAV', description: 'Boîte à débit variable', iconKey: 'vav', tags: ['vav', 'débit variable'] },
  { key: 'ventilateur', category: 'VENTILATION', label: 'Ventilateur', description: 'Ventilateur centrifuge ou hélicoïde', iconKey: 'fan', tags: ['ventilateur'] },

  // HYDRAULIQUE
  { key: 'pac', category: 'HYDRAULIQUE', label: 'PAC', description: 'Pompe à chaleur air/eau ou eau/eau', iconKey: 'heatpump', tags: ['pac', 'pompe à chaleur'] },
  { key: 'groupe-froid', category: 'HYDRAULIQUE', label: 'Groupe froid', description: 'Groupe de production d\'eau glacée', iconKey: 'chiller', tags: ['groupe froid', 'eau glacée'] },
  { key: 'chaudiere', category: 'HYDRAULIQUE', label: 'Chaudière', description: 'Chaudière gaz condensation ou biomasse', iconKey: 'boiler', tags: ['chaudière'] },
  { key: 'ballon-ecs', category: 'HYDRAULIQUE', label: 'Ballon ECS', description: "Ballon de stockage d'eau chaude sanitaire", iconKey: 'tank', tags: ['ballon', 'ecs', 'stockage'] },
  { key: 'echangeur', category: 'HYDRAULIQUE', label: 'Échangeur', description: 'Échangeur à plaques', iconKey: 'plate-exchanger', tags: ['échangeur', 'plaques'] },
  { key: 'pompe', category: 'HYDRAULIQUE', label: 'Pompe', description: 'Pompe de circulation à vitesse variable', iconKey: 'pump', tags: ['pompe', 'circulateur'] },

  // PLOMBERIE
  { key: 'production-ecs', category: 'PLOMBERIE', label: 'Production ECS', description: "Poste de production d'eau chaude sanitaire", iconKey: 'tank', tags: ['ecs', 'production'] },
  { key: 'bouclage', category: 'PLOMBERIE', label: 'Bouclage', description: 'Réseau de bouclage ECS', iconKey: 'loop', tags: ['bouclage'] },
  { key: 'reseau-ef-ecs', category: 'PLOMBERIE', label: 'Réseaux EF/ECS', description: "Réseau d'eau froide / eau chaude sanitaire", iconKey: 'pipe', tags: ['ef', 'ecs', 'réseau'] },
  { key: 'traitement-eau', category: 'PLOMBERIE', label: "Traitement d'eau", description: "Adoucisseur, filtration, traitement anti-légionelle", iconKey: 'filter', tags: ['traitement', 'eau'] },

  // DÉSENFUMAGE
  { key: 'tourelle', category: 'DESENFUMAGE', label: 'Tourelle', description: 'Tourelle d\'extraction de désenfumage', iconKey: 'turret', tags: ['tourelle', 'désenfumage'] },
  { key: 'volet', category: 'DESENFUMAGE', label: 'Volet', description: 'Volet de désenfumage motorisé', iconKey: 'shutter', tags: ['volet'] },
  { key: 'conduit-desenfumage', category: 'DESENFUMAGE', label: 'Conduit', description: 'Conduit coupe-feu de désenfumage', iconKey: 'duct', tags: ['conduit', 'coupe-feu'] },

  // ÉNERGIE
  { key: 'panneaux-pv', category: 'ENERGIE', label: 'Panneaux PV', description: 'Champ photovoltaïque', iconKey: 'solar', tags: ['photovoltaïque', 'pv'] },
  { key: 'gtb', category: 'ENERGIE', label: 'GTB', description: 'Gestion technique du bâtiment', iconKey: 'bms', tags: ['gtb', 'supervision'] },
  { key: 'comptage', category: 'ENERGIE', label: 'Comptage', description: "Comptage d'énergie et sous-comptage", iconKey: 'meter', tags: ['comptage', 'énergie'] },
];

export function libraryItemsByCategory(category: LibraryCategoryKey): LibraryItemDef[] {
  return HVAC_LIBRARY.filter((item) => item.category === category);
}

export function findLibraryItem(key: string): LibraryItemDef | undefined {
  return HVAC_LIBRARY.find((item) => item.key === key);
}
