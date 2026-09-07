import PptxGenJS from 'pptxgenjs';
import type { PresentationModel, SlideElementModel } from '@/lib/types';
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '@/lib/types';

// Convertit le modèle interne (px, base 1280x720) en pouces PowerPoint
// (slide 13.33" x 7.5", format 16:9 standard).
const PPTX_WIDTH_IN = 13.333;
const PPTX_HEIGHT_IN = 7.5;
const SCALE_X = PPTX_WIDTH_IN / SLIDE_WIDTH;
const SCALE_Y = PPTX_HEIGHT_IN / SLIDE_HEIGHT;

function px2inX(v: number) {
  return Number((v * SCALE_X).toFixed(3));
}
function px2inY(v: number) {
  return Number((v * SCALE_Y).toFixed(3));
}

function addElement(slide: PptxGenJS.Slide, el: SlideElementModel) {
  const x = px2inX(el.x);
  const y = px2inY(el.y);
  const w = px2inX(el.width);
  const h = px2inY(el.height);

  switch (el.type) {
    case 'text': {
      slide.addText(el.props.text || '', {
        x,
        y,
        w,
        h,
        fontSize: Math.round(el.props.fontSize * SCALE_Y * 4),
        bold: el.props.fontWeight >= 600,
        color: el.props.color.replace('#', ''),
        align: el.props.align,
        fontFace: 'Inter',
        valign: 'top',
      });
      break;
    }
    case 'shape': {
      const shapeType =
        el.props.kind === 'ellipse' ? 'ellipse' : el.props.kind === 'line' || el.props.kind === 'arrow' ? 'line' : 'rect';
      slide.addShape(shapeType, {
        x,
        y,
        w,
        h,
        fill: { color: el.props.fill.replace('#', '') },
        line: { color: el.props.stroke.replace('#', ''), width: el.props.strokeWidth },
      });
      break;
    }
    case 'image': {
      if (el.props.src.startsWith('data:')) {
        slide.addImage({ data: el.props.src, x, y, w, h });
      }
      break;
    }
    case 'table': {
      const rows = [el.props.columns, ...el.props.rows];
      slide.addTable(
        rows.map((row, ri) =>
          row.map((cell) => ({
            text: cell,
            options: ri === 0 ? { bold: true, fill: { color: el.props.headerColor.replace('#', '') }, color: 'FFFFFF' } : {},
          })),
        ),
        { x, y, w, h, fontSize: 11, border: { type: 'solid', color: 'DDDDDD', pt: 0.5 } },
      );
      break;
    }
    case 'icon':
    case 'diagram':
    case 'chart':
    default: {
      // MVP : rendu vectoriel fidèle réservé à l'export PNG/PDF (snapshot DOM).
      // Le PPTX reçoit un placeholder identifiable + libellé pour rester modifiable.
      slide.addShape('rect', { x, y, w, h, fill: { color: 'F1F5F9' }, line: { color: 'CBD5E1', width: 1 } });
      slide.addText(el.type.toUpperCase(), { x, y, w, h, fontSize: 10, color: '64748B', align: 'center', valign: 'middle' });
      break;
    }
  }
}

/** Génère le fichier PPTX et retourne un Buffer (utilisable côté serveur). */
export async function generatePptxBuffer(presentation: PresentationModel): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'PHD_16x9', width: PPTX_WIDTH_IN, height: PPTX_HEIGHT_IN });
  pptx.layout = 'PHD_16x9';
  pptx.author = 'PRESENT HVAC DESIGNER';
  pptx.title = presentation.title;

  const sortedSlides = [...presentation.slides].sort((a, b) => a.order - b.order);
  for (const slideModel of sortedSlides) {
    const slide = pptx.addSlide();
    if (slideModel.background.type === 'color') {
      slide.background = { color: slideModel.background.value.replace('#', '') };
    }
    if (slideModel.notes) slide.addNotes(slideModel.notes);

    const sortedElements = [...slideModel.elements].sort((a, b) => a.zIndex - b.zIndex);
    for (const el of sortedElements) addElement(slide, el);
  }

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return out as Buffer;
}
