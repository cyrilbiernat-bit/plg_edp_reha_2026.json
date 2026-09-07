// Traduit entre le modèle relationnel Prisma (Presentation/Slide/SlideElement)
// et le modèle JSON utilisé par l'éditeur (PresentationModel — src/lib/types.ts).
// Isolé ici pour que les routes API restent lisibles.

import type { Prisma, Presentation as DbPresentation, Slide as DbSlide, SlideElement as DbSlideElement } from '@prisma/client';
import type { PresentationModel, PresentationTheme, SlideElementModel, SlideModel } from '@/lib/types';

type FullDbPresentation = DbPresentation & { slides: (DbSlide & { elements: DbSlideElement[] })[] };

export function dbToPresentationModel(p: FullDbPresentation): PresentationModel {
  return {
    id: p.id,
    title: p.title,
    templateKey: p.templateKey ?? undefined,
    theme: p.theme as unknown as PresentationTheme,
    updatedAt: p.updatedAt.toISOString(),
    slides: [...p.slides]
      .sort((a, b) => a.order - b.order)
      .map(
        (s): SlideModel => ({
          id: s.id,
          order: s.order,
          layoutKey: s.layoutKey ?? undefined,
          background: s.background as unknown as SlideModel['background'],
          notes: s.notes ?? undefined,
          elements: s.elements.map(
            (el): SlideElementModel =>
              ({
                id: el.id,
                type: el.type.toLowerCase() as SlideElementModel['type'],
                x: el.x,
                y: el.y,
                width: el.width,
                height: el.height,
                rotation: el.rotation,
                zIndex: el.zIndex,
                locked: el.locked,
                props: el.props,
              }) as unknown as SlideElementModel,
          ),
        }),
      ),
  };
}

/** Construit les inputs Prisma imbriqués pour créer une présentation complète en une transaction. */
export function presentationModelToCreateInput(
  model: PresentationModel,
  projectId: string,
  ownerId: string,
): Prisma.PresentationCreateInput {
  return {
    id: model.id,
    title: model.title,
    templateKey: model.templateKey,
    theme: model.theme as unknown as Prisma.InputJsonValue,
    project: { connect: { id: projectId } },
    owner: { connect: { id: ownerId } },
    slides: {
      create: model.slides.map((slide) => ({
        id: slide.id,
        order: slide.order,
        layoutKey: slide.layoutKey,
        background: slide.background as unknown as Prisma.InputJsonValue,
        notes: slide.notes,
        elements: {
          create: slide.elements.map((el) => ({
            id: el.id,
            type: el.type.toUpperCase() as Prisma.SlideElementCreateWithoutSlideInput['type'],
            x: el.x,
            y: el.y,
            width: el.width,
            height: el.height,
            rotation: el.rotation,
            zIndex: el.zIndex,
            locked: el.locked ?? false,
            props: el.props as unknown as Prisma.InputJsonValue,
          })),
        },
      })),
    },
  };
}
