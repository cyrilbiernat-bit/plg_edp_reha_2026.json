import { NextResponse } from 'next/server';
import { generatePptxBuffer } from '@/lib/export/pptx';
import type { PresentationModel } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const presentation = (await request.json().catch(() => null)) as PresentationModel | null;
  if (!presentation || !Array.isArray(presentation.slides)) {
    return NextResponse.json({ error: 'Présentation invalide.' }, { status: 400 });
  }

  try {
    const buffer = await generatePptxBuffer(presentation);
    const filename = `${presentation.title.replace(/[^\w\-]+/g, '_') || 'presentation'}.pptx`;
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur export PPTX' }, { status: 500 });
  }
}
