import { NextResponse } from 'next/server';
import { completeJson, AIConfigError } from '@/lib/ai/claude';
import { SLIDES_FROM_DOCUMENT_SYSTEM_PROMPT, slidesFromDocumentUserPrompt } from '@/lib/ai/prompts';
import type { AISlideSpec } from '@/lib/ai/build-slides';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const text = body?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return NextResponse.json({ error: 'Le champ "text" est requis.' }, { status: 400 });
  }

  try {
    const result = await completeJson<{ slides: AISlideSpec[] }>({
      system: SLIDES_FROM_DOCUMENT_SYSTEM_PROMPT,
      user: slidesFromDocumentUserPrompt(text),
      maxTokens: 3000,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur IA' }, { status: 502 });
  }
}
