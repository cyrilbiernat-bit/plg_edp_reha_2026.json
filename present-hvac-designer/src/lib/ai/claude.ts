import Anthropic from '@anthropic-ai/sdk';

// Enveloppe fine autour du SDK Anthropic. L'app est pensée multi-provider
// (Claude / GPT / Mistral — voir AI_PROVIDER dans .env.example) : cette
// fonction est le seul point qui appelle réellement un LLM pour la
// génération de texte JSON structuré ; les routes API en dépendent toutes.

export class AIConfigError extends Error {}

function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new AIConfigError(
      "ANTHROPIC_API_KEY manquante — renseignez-la dans .env.local pour activer les fonctions IA (voir .env.example).",
    );
  }
  return new Anthropic({ apiKey });
}

export interface JsonCompletionOptions {
  system: string;
  user: string;
  maxTokens?: number;
}

/** Appelle Claude et parse la réponse comme JSON strict. */
export async function completeJson<T>(options: JsonCompletionOptions): Promise<T> {
  const client = getClient();
  const message = await client.messages.create({
    model: 'claude-sonnet-5',
    max_tokens: options.maxTokens ?? 2000,
    system: options.system,
    messages: [{ role: 'user', content: options.user }],
  });

  const textBlock = message.content.find((block) => block.type === 'text');
  const raw = textBlock && 'text' in textBlock ? textBlock.text : '';
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(`Réponse IA non exploitable (JSON introuvable) : ${raw.slice(0, 200)}`);
  }
  return JSON.parse(jsonMatch[0]) as T;
}
