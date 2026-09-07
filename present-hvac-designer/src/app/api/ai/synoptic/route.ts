import { NextResponse } from 'next/server';
import { completeJson, AIConfigError } from '@/lib/ai/claude';
import { SYNOPTIC_SYSTEM_PROMPT, synopticUserPrompt } from '@/lib/ai/prompts';
import { layoutSynopticNodes, type RawSynopticNode } from '@/lib/ai/layout-synoptic';
import type { DiagramEdge, DiagramProps } from '@/lib/types';

export const runtime = 'nodejs';

interface RawSynopticResponse {
  variant: 'hydraulic' | 'aeraulic';
  nodes: RawSynopticNode[];
  edges: DiagramEdge[];
}

const DIAGRAM_WIDTH = 900;
const DIAGRAM_HEIGHT = 460;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const description = body?.description;
  if (typeof description !== 'string' || !description.trim()) {
    return NextResponse.json({ error: 'Le champ "description" est requis.' }, { status: 400 });
  }

  try {
    const raw = await completeJson<RawSynopticResponse>({
      system: SYNOPTIC_SYSTEM_PROMPT,
      user: synopticUserPrompt(description),
      maxTokens: 1200,
    });

    const nodes = layoutSynopticNodes(raw.nodes, raw.edges, DIAGRAM_WIDTH, DIAGRAM_HEIGHT);
    const props: DiagramProps = { variant: raw.variant, nodes, edges: raw.edges };
    return NextResponse.json(props);
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur IA' }, { status: 502 });
  }
}
