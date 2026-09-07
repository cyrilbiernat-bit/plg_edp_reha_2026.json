import type { TemplateCategory } from './types';

export type { TemplateCategory };

export interface TemplateDef {
  key: string;
  name: string;
  category: TemplateCategory;
  description: string;
  sections: string[];
}

export const TEMPLATES: TemplateDef[] = [
  {
    key: 'soutenance-ao',
    name: 'Soutenance AO',
    category: 'SOUTENANCE_AO',
    description: "Trame de soutenance d'appel d'offres CVC/Plomberie",
    sections: ['Couverture', 'Équipe projet', 'Compréhension du besoin', 'Solutions techniques', 'Méthodologie', 'Planning', 'Conclusion'],
  },
  {
    key: 'conception-realisation',
    name: 'Conception-réalisation',
    category: 'CONCEPTION_REALISATION',
    description: 'Dossier de conception pour marché en conception-réalisation',
    sections: ['Couverture', 'Analyse du programme', 'Concept énergétique', 'Dimensionnements', 'Estimations', 'Planning', 'Conclusion'],
  },
  {
    key: 'rehabilitation',
    name: 'Réhabilitation',
    category: 'REHABILITATION',
    description: "Présentation d'un projet de réhabilitation CVC/Plomberie",
    sections: ['Couverture', 'État des lieux', 'Contraintes', 'Solutions proposées', 'Phasage travaux', 'Estimations', 'Conclusion'],
  },
  {
    key: 'offre-commerciale',
    name: 'Offre commerciale',
    category: 'OFFRE_COMMERCIALE',
    description: 'Présentation commerciale synthétique orientée bénéfices client',
    sections: ['Couverture', "Compréhension de l'enjeu", 'Notre solution', 'Références', 'Chiffrage', 'Prochaines étapes'],
  },
  {
    key: 'note-methodologique',
    name: 'Note méthodologique',
    category: 'NOTE_METHODOLOGIQUE',
    description: "Note méthodologique détaillée pour dossier d'offre",
    sections: ['Couverture', 'Organisation', 'Phasage', 'Moyens', 'Contrôle qualité', 'Sécurité/Environnement'],
  },
];

export function templatesByCategory(category: TemplateCategory): TemplateDef[] {
  return TEMPLATES.filter((t) => t.category === category);
}

export function findTemplate(key: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.key === key);
}
