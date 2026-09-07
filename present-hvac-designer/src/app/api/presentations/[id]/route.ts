import { NextResponse } from 'next/server';
import { prisma, isDatabaseConfigured } from '@/lib/prisma';
import { dbToPresentationModel } from '@/lib/db/presentation-mapper';

export const runtime = 'nodejs';

const DB_DISABLED_MESSAGE =
  "Persistance serveur désactivée : DATABASE_URL n'est pas configurée. L'éditeur fonctionne en local (localStorage).";

// GET /api/presentations/:id — renvoie le PresentationModel complet (slides + éléments).
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!isDatabaseConfigured()) return NextResponse.json({ error: DB_DISABLED_MESSAGE }, { status: 501 });

  const presentation = await prisma.presentation.findUnique({
    where: { id: params.id },
    include: { slides: { include: { elements: true } } },
  });
  if (!presentation) return NextResponse.json({ error: 'Présentation introuvable.' }, { status: 404 });

  return NextResponse.json(dbToPresentationModel(presentation));
}

// DELETE /api/presentations/:id
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  if (!isDatabaseConfigured()) return NextResponse.json({ error: DB_DISABLED_MESSAGE }, { status: 501 });

  await prisma.presentation.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}

// PATCH /api/presentations/:id — renomme uniquement (l'édition fine des slides
// passe par la resynchronisation complète via POST, plus simple que des PATCH
// partiels sur une arborescence slides/éléments — voir docs/ARCHITECTURE.md).
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isDatabaseConfigured()) return NextResponse.json({ error: DB_DISABLED_MESSAGE }, { status: 501 });

  const body = await request.json().catch(() => null);
  if (typeof body?.title !== 'string') return NextResponse.json({ error: 'title requis' }, { status: 400 });

  await prisma.presentation.update({ where: { id: params.id }, data: { title: body.title } });
  return NextResponse.json({ ok: true });
}
