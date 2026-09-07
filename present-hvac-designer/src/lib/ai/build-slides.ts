import { SLIDE_HEIGHT, SLIDE_WIDTH, type SlideModel, type SlideElementModel, type TextElement, type ShapeElement } from '@/lib/types';
import { uid } from '@/lib/utils';

export interface AISlideSpec {
  title: string;
  subtitle?: string | null;
  bullets: string[];
  visual: 'diagram' | 'table' | 'icon-grid' | 'none';
}

const MARGIN = 64;
const CONTENT_TOP = 180;

/** Construit un SlideModel complet (titre, sous-titre, puces, placeholder visuel) à partir d'une spec IA. */
export function buildSlideFromSpec(spec: AISlideSpec, order: number): SlideModel {
  const hasVisual = spec.visual !== 'none';
  const textColWidth = hasVisual ? SLIDE_WIDTH * 0.52 - MARGIN * 1.5 : SLIDE_WIDTH - MARGIN * 2;

  const title: TextElement = {
    id: uid('el'),
    type: 'text',
    x: MARGIN,
    y: 64,
    width: SLIDE_WIDTH - MARGIN * 2,
    height: 70,
    rotation: 0,
    zIndex: 1,
    props: { text: spec.title, fontSize: 34, fontWeight: 700, color: '#0A2540', align: 'left', lineHeight: 1.15, isTitle: true },
  };

  const elements: SlideElementModel[] = [title];

  let cursorY = CONTENT_TOP;
  if (spec.subtitle) {
    elements.push({
      id: uid('el'),
      type: 'text',
      x: MARGIN,
      y: cursorY,
      width: textColWidth,
      height: 40,
      rotation: 0,
      zIndex: 1,
      props: { text: spec.subtitle, fontSize: 16, fontWeight: 500, color: '#0B5FFF', align: 'left', lineHeight: 1.3 },
    } satisfies TextElement);
    cursorY += 56;
  }

  if (spec.bullets.length) {
    const bulletsText = spec.bullets.map((b) => `•  ${b}`).join('\n\n');
    elements.push({
      id: uid('el'),
      type: 'text',
      x: MARGIN,
      y: cursorY,
      width: textColWidth,
      height: SLIDE_HEIGHT - cursorY - 60,
      rotation: 0,
      zIndex: 1,
      props: { text: bulletsText, fontSize: 15, fontWeight: 400, color: '#334155', align: 'left', lineHeight: 1.6 },
    } satisfies TextElement);
  }

  if (hasVisual) {
    const visualX = SLIDE_WIDTH * 0.52 + MARGIN * 0.5;
    const visualW = SLIDE_WIDTH - visualX - MARGIN;
    elements.push({
      id: uid('el'),
      type: 'shape',
      x: visualX,
      y: CONTENT_TOP,
      width: visualW,
      height: SLIDE_HEIGHT - CONTENT_TOP - 60,
      rotation: 0,
      zIndex: 0,
      props: { kind: 'rect', fill: '#F1F5F9', stroke: '#CBD5E1', strokeWidth: 1, radius: 12 },
    } satisfies ShapeElement);
  }

  return {
    id: uid('slide'),
    order,
    background: { type: 'color', value: '#FFFFFF' },
    elements,
  };
}
