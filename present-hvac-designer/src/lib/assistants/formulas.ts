// Assistants métier — calculs indicatifs de pré-dimensionnement pour
// alimenter rapidement une slide de présentation. Formules simplifiées
// (physique de l'air/eau à conditions standard) : à confirmer par une note
// de calcul détaillée avant tout dimensionnement contractuel.

import type { CTAAssistantInput, ECSAssistantInput, PACAssistantInput } from '@/lib/types';

const AIR_FACTOR = 0.34; // Wh/(m³·K) — ρ·cp de l'air à 20°C, ramené à l'heure
const WATER_FACTOR = 1.163; // Wh/(L·K) — capacité thermique volumique de l'eau

export interface CTAAssistantOutput {
  deltaT: number;
  puissanceRecupereeKw: number;
  puissanceRecupereeSansRoueKw: number;
  economieAnnuelleEstimeeKwh: number;
}

export function computeCTA(input: CTAAssistantInput): CTAAssistantOutput {
  const deltaT = Math.abs(input.tempExtraction - input.tempSoufflage);
  const puissanceBruteKw = (AIR_FACTOR * input.debitM3h * deltaT) / 1000;
  const puissanceRecupereeKw = puissanceBruteKw * input.rendementRoue;
  return {
    deltaT: Number(deltaT.toFixed(1)),
    puissanceRecupereeKw: Number(puissanceRecupereeKw.toFixed(1)),
    puissanceRecupereeSansRoueKw: Number(puissanceBruteKw.toFixed(1)),
    economieAnnuelleEstimeeKwh: Number((puissanceRecupereeKw * 2000).toFixed(0)), // ~2000h de fonctionnement équivalent/an
  };
}

export interface ECSAssistantOutput {
  energieJournaliereKwh: number;
  puissanceMoyenneKw: number;
  tauxRenouvellementJournalier: number;
}

export function computeECS(input: ECSAssistantInput): ECSAssistantOutput {
  const deltaT = input.temperatureConsigne - 10; // eau froide de ville estimée à 10°C
  const energieJournaliereKwh = (WATER_FACTOR * input.besoinJournalierLitres * deltaT) / 1000;
  return {
    energieJournaliereKwh: Number(energieJournaliereKwh.toFixed(1)),
    puissanceMoyenneKw: Number((energieJournaliereKwh / 24).toFixed(2)),
    tauxRenouvellementJournalier: Number((input.besoinJournalierLitres / input.volumeStockageLitres).toFixed(2)),
  };
}

export interface PACAssistantOutput {
  deltaT: number;
  puissanceElectriqueKw: number;
  debitEauM3h: number;
  puissanceFrigorifiqueRecupereeKw: number;
}

export function computePAC(input: PACAssistantInput): PACAssistantOutput {
  const deltaT = Math.abs(input.regimeEauDepart - input.regimeEauRetour);
  const puissanceElectriqueKw = input.puissanceKw / input.cop;
  const debitEauM3h = deltaT > 0 ? (input.puissanceKw * 1000) / (WATER_FACTOR * deltaT) / 1000 : 0;
  return {
    deltaT: Number(deltaT.toFixed(1)),
    puissanceElectriqueKw: Number(puissanceElectriqueKw.toFixed(1)),
    debitEauM3h: Number(debitEauM3h.toFixed(2)),
    puissanceFrigorifiqueRecupereeKw: Number((input.puissanceKw - puissanceElectriqueKw).toFixed(1)),
  };
}
