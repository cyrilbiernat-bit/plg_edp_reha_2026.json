'use client';

import { useMemo, useRef, useState } from 'react';
import { useEditorStore } from '@/lib/store/editor-store';
import { SLIDE_HEIGHT, SLIDE_WIDTH, type IconElement, type SlideElementModel } from '@/lib/types';
import { snapBox } from '@/lib/canvas/snapping';
import { AlignmentGuides, type GuideLines } from './AlignmentGuides';
import { SlideElementView, type ResizeHandle } from './SlideElementView';
import { uid, clamp } from '@/lib/utils';
import { findLibraryItem } from '@/lib/hvac-library/catalog';

const NO_GUIDES: GuideLines = { vertical: [], horizontal: [] };
const MIN_SIZE = 24;

export function Canvas({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement> }) {
  const presentation = useEditorStore((s) => s.presentation);
  const activeSlideId = useEditorStore((s) => s.activeSlideId);
  const selectedElementId = useEditorStore((s) => s.selectedElementId);
  const zoom = useEditorStore((s) => s.zoom);
  const gridEnabled = useEditorStore((s) => s.gridEnabled);
  const selectElement = useEditorStore((s) => s.selectElement);
  const updateElement = useEditorStore((s) => s.updateElement);
  const addElement = useEditorStore((s) => s.addElement);
  const commit = useEditorStore((s) => s.commit);
  const bringToFront = useEditorStore((s) => s.bringToFront);

  const slide = presentation.slides.find((s) => s.id === activeSlideId) ?? presentation.slides[0];
  const [guides, setGuides] = useState<GuideLines>(NO_GUIDES);
  const dragState = useRef<{
    kind: 'move' | 'resize';
    handle?: ResizeHandle;
    elementId: string;
    startPointer: { x: number; y: number };
    startBox: { x: number; y: number; width: number; height: number };
  } | null>(null);

  const otherElements = useMemo(
    () => (slide ? slide.elements : []),
    [slide],
  );

  if (!slide) return null;

  function toSlideSpace(clientX: number, clientY: number) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
  }

  function handlePointerDownMove(e: React.PointerEvent, element: SlideElementModel) {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toSlideSpace(e.clientX, e.clientY);
    dragState.current = {
      kind: 'move',
      elementId: element.id,
      startPointer: p,
      startBox: { x: element.x, y: element.y, width: element.width, height: element.height },
    };
  }

  function handlePointerDownResize(e: React.PointerEvent, element: SlideElementModel, handle: ResizeHandle) {
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toSlideSpace(e.clientX, e.clientY);
    dragState.current = {
      kind: 'resize',
      handle,
      elementId: element.id,
      startPointer: p,
      startBox: { x: element.x, y: element.y, width: element.width, height: element.height },
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragState.current;
    if (!drag || !slide) return;
    const p = toSlideSpace(e.clientX, e.clientY);
    const dx = p.x - drag.startPointer.x;
    const dy = p.y - drag.startPointer.y;
    const others = otherElements.filter((el) => el.id !== drag.elementId);

    if (drag.kind === 'move') {
      const proposed = { x: drag.startBox.x + dx, y: drag.startBox.y + dy, width: drag.startBox.width, height: drag.startBox.height };
      const snapped = snapBox(proposed, others, gridEnabled);
      const x = clamp(snapped.x, 0, SLIDE_WIDTH - drag.startBox.width);
      const y = clamp(snapped.y, 0, SLIDE_HEIGHT - drag.startBox.height);
      updateElement(slide.id, drag.elementId, { x, y });
      setGuides({ vertical: snapped.verticalGuides, horizontal: snapped.horizontalGuides });
    } else if (drag.kind === 'resize' && drag.handle) {
      let { x, y, width, height } = drag.startBox;
      const h = drag.handle;
      if (h.includes('e')) width = Math.max(MIN_SIZE, drag.startBox.width + dx);
      if (h.includes('s')) height = Math.max(MIN_SIZE, drag.startBox.height + dy);
      if (h.includes('w')) {
        width = Math.max(MIN_SIZE, drag.startBox.width - dx);
        x = drag.startBox.x + drag.startBox.width - width;
      }
      if (h.includes('n')) {
        height = Math.max(MIN_SIZE, drag.startBox.height - dy);
        y = drag.startBox.y + drag.startBox.height - height;
      }
      updateElement(slide.id, drag.elementId, { x, y, width, height });
      setGuides(NO_GUIDES);
    }
  }

  function handlePointerUp() {
    if (dragState.current) commit();
    dragState.current = null;
    setGuides(NO_GUIDES);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/x-hvac-library-item');
    if (!raw) return;
    const { key } = JSON.parse(raw) as { key: string };
    const item = findLibraryItem(key);
    if (!item) return;
    const p = toSlideSpace(e.clientX, e.clientY);
    const size = 120;
    const element: IconElement = {
      id: uid('el'),
      type: 'icon',
      x: clamp(p.x - size / 2, 0, SLIDE_WIDTH - size),
      y: clamp(p.y - size / 2, 0, SLIDE_HEIGHT - size),
      width: size,
      height: size,
      rotation: 0,
      zIndex: (Math.max(0, ...slide.elements.map((el) => el.zIndex)) || 0) + 1,
      props: { libraryKey: item.key, color: '#0B5FFF', view: '2d' },
    };
    addElement(slide.id, element);
  }

  const gridStyle = gridEnabled
    ? {
        backgroundImage:
          'linear-gradient(to right, rgba(100,116,139,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.12) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }
    : undefined;

  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-muted/40 p-10">
      <div
        ref={canvasRef}
        data-slide-canvas
        className="relative shrink-0 overflow-hidden rounded-md bg-white shadow-canvas"
        style={{
          width: SLIDE_WIDTH * zoom,
          height: SLIDE_HEIGHT * zoom,
          background: slide.background.value,
        }}
        onPointerMove={(e) => handlePointerMove(e)}
        onPointerUp={handlePointerUp}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onPointerDown={() => selectElement(null)}
      >
        <div className="absolute inset-0" style={{ ...gridStyle, transform: `scale(${zoom})`, transformOrigin: 'top left', width: SLIDE_WIDTH, height: SLIDE_HEIGHT }}>
          {[...slide.elements]
            .sort((a, b) => a.zIndex - b.zIndex)
            .map((element) => (
              <SlideElementView
                key={element.id}
                element={element}
                selected={element.id === selectedElementId}
                zoom={zoom}
                onSelect={() => {
                  selectElement(element.id);
                  bringToFront(slide.id, element.id);
                }}
                onPointerDownMove={(e) => handlePointerDownMove(e, element)}
                onPointerDownResize={(e, handle) => handlePointerDownResize(e, element, handle)}
              />
            ))}
          <AlignmentGuides guides={guides} />
        </div>
      </div>
    </div>
  );
}
