import { NextResponse } from 'next/server';
import { completeJson, AIConfigError } from '@/lib/ai/claude';
import { REWRITE_SYSTEM_PROMPT, rewriteUserPrompt } from '@/lib/ai/prompts';
import type { RewriteResult } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const text = body?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return NextResponse.json({ error: 'Le champ "text" est requis.' }, { status: 400 });
  }

  try {
    const result = await completeJson<RewriteResult>({
      system: REWRITE_SYSTEM_PROMPT,
      user: rewriteUserPrompt(text),
      maxTokens: 800,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur IA' }, { status: 502 });
  }
}
