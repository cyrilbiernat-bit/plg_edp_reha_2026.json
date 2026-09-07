'use client';

import { useEditorStore } from '@/lib/store/editor-store';
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const THUMB_W = 140;
const THUMB_H = (THUMB_W * SLIDE_HEIGHT) / SLIDE_WIDTH;

export function SlidesPanel() {
  const slides = useEditorStore((s) => s.presentation.slides);
  const activeSlideId = useEditorStore((s) => s.activeSlideId);
  const setActiveSlide = useEditorStore((s) => s.setActiveSlide);
  const addSlide = useEditorStore((s) => s.addSlide);
  const duplicateSlide = useEditorStore((s) => s.duplicateSlide);
  const removeSlide = useEditorStore((s) => s.removeSlide);

  return (
    <div className="flex h-40 shrink-0 items-center gap-3 overflow-x-auto border-t border-border bg-card px-4 py-3">
      {[...slides]
        .sort((a, b) => a.order - b.order)
        .map((slide, i) => (
          <div key={slide.id} className="group relative shrink-0">
            <button
              onClick={() => setActiveSlide(slide.id)}
              className={cn(
                'relative overflow-hidden rounded-md border-2 bg-white shadow-sm transition-all',
                slide.id === activeSlideId ? 'border-primary' : 'border-transparent hover:border-border',
              )}
              style={{ width: THUMB_W, height: THUMB_H, background: slide.background.value }}
            >
              <div style={{ transform: `scale(${THUMB_W / SLIDE_WIDTH})`, transformOrigin: 'top left', width: SLIDE_WIDTH, height: SLIDE_HEIGHT }}>
                {slide.elements.map((el) => (
                  <div
                    key={el.id}
                    className="absolute rounded-sm bg-slate-300/60"
                    style={{ left: el.x, top: el.y, width: el.width, height: el.height }}
                  />
                ))}
              </div>
              <span className="absolute bottom-1 left-1.5 rounded bg-black/60 px-1 text-[9px] font-medium text-white">{i + 1}</span>
            </button>
            <div className="mt-1 hidden items-center justify-center gap-1 group-hover:flex">
              <button onClick={() => duplicateSlide(slide.id)} className="text-[10px] text-muted-foreground hover:text-foreground">
                Dupliquer
              </button>
              <span className="text-[10px] text-border">·</span>
              <button onClick={() => removeSlide(slide.id)} className="text-[10px] text-destructive hover:opacity-80">
                Supprimer
              </button>
            </div>
          </div>
        ))}
      <Button
        variant="outline"
        size="sm"
        className="shrink-0 flex-col"
        style={{ width: THUMB_W, height: THUMB_H }}
        onClick={() => addSlide(activeSlideId)}
      >
        + Slide
      </Button>
    </div>
  );
}
