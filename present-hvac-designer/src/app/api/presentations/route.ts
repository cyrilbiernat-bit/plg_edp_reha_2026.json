import { NextResponse } from 'next/server';
import { prisma, isDatabaseConfigured } from '@/lib/prisma';
import { presentationModelToCreateInput } from '@/lib/db/presentation-mapper';
import type { PresentationModel } from '@/lib/types';

export const runtime = 'nodejs';

const DB_DISABLED_MESSAGE =
  "Persistance serveur désactivée : DATABASE_URL n'est pas configurée. L'éditeur fonctionne en local (localStorage) — voir .env.example pour activer PostgreSQL/Prisma.";

// GET /api/presentations?projectId=... — liste les présentations d'un projet.
export async function GET(request: Request) {
  if (!isDatabaseConfigured()) return NextResponse.json({ error: DB_DISABLED_MESSAGE }, { status: 501 });

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');
  if (!projectId) return NextResponse.json({ error: 'projectId requis' }, { status: 400 });

  const presentations = await prisma.presentation.findMany({
    where: { projectId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, title: true, updatedAt: true, templateKey: true },
  });
  return NextResponse.json({ presentations });
}

// POST /api/presentations — crée une présentation à partir du modèle éditeur.
// Body: { presentation: PresentationModel, projectId: string, ownerId: string }
export async function POST(request: Request) {
  if (!isDatabaseConfigured()) return NextResponse.json({ error: DB_DISABLED_MESSAGE }, { status: 501 });

  const body = await request.json().catch(() => null);
  const presentation = body?.presentation as PresentationModel | undefined;
  const projectId = body?.projectId as string | undefined;
  const ownerId = body?.ownerId as string | undefined;
  if (!presentation || !projectId || !ownerId) {
    return NextResponse.json({ error: 'presentation, projectId et ownerId sont requis.' }, { status: 400 });
  }

  const created = await prisma.presentation.create({
    data: presentationModelToCreateInput(presentation, projectId, ownerId),
    select: { id: true },
  });
  return NextResponse.json({ id: created.id }, { status: 201 });
}
