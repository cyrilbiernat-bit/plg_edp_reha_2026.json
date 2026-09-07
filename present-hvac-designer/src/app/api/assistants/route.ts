import { NextResponse } from 'next/server';
import { computeCTA, computeECS, computePAC } from '@/lib/assistants/formulas';
import type { CTAAssistantInput, ECSAssistantInput, PACAssistantInput } from '@/lib/types';

export const runtime = 'nodejs';

// POST /api/assistants — body: { kind: 'CTA' | 'ECS' | 'PAC', input: {...} }
// Calcul de pré-dimensionnement synchrone (pas d'appel IA nécessaire ici) —
// voir src/lib/assistants/formulas.ts. Persisté en AssistantRun côté DB en
// Phase 2 pour tracer l'historique par projet.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const kind = body?.kind;
  const input = body?.input;
  if (!kind || !input) return NextResponse.json({ error: 'kind et input sont requis.' }, { status: 400 });

  try {
    switch (kind) {
      case 'CTA':
        return NextResponse.json({ output: computeCTA(input as CTAAssistantInput) });
      case 'ECS':
        return NextResponse.json({ output: computeECS(input as ECSAssistantInput) });
      case 'PAC':
        return NextResponse.json({ output: computePAC(input as PACAssistantInput) });
      default:
        return NextResponse.json({ error: `Assistant "${kind}" inconnu.` }, { status: 400 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur de calcul' }, { status: 500 });
  }
}
