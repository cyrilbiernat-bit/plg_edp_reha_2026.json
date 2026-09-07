'use client';

import { create } from 'zustand';
import {
  DEFAULT_THEME,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type PresentationModel,
  type PresentationTheme,
  type SlideElementModel,
  type SlideModel,
} from '@/lib/types';
import { uid } from '@/lib/utils';
import { findTemplate } from '@/lib/templates/catalog';
import { buildSlideFromSpec } from '@/lib/ai/build-slides';

export function createPresentation(title: string, templateKey?: string): PresentationModel {
  const template = templateKey ? findTemplate(templateKey) : undefined;
  const slides = template
    ? template.sections.map((section, i) => buildSlideFromSpec({ title: section, bullets: [], visual: 'none' }, i))
    : [emptySlide(0)];
  return {
    id: uid('pres'),
    title,
    templateKey,
    theme: DEFAULT_THEME,
    slides,
    updatedAt: new Date().toISOString(),
  };
}

function emptySlide(order: number): SlideModel {
  return {
    id: uid('slide'),
    order,
    background: { type: 'color', value: '#FFFFFF' },
    elements: [],
  };
}

function emptyPresentation(title: string): PresentationModel {
  return {
    id: uid('pres'),
    title,
    theme: DEFAULT_THEME,
    slides: [emptySlide(0)],
    updatedAt: new Date().toISOString(),
  };
}

interface HistoryState {
  past: PresentationModel[];
  future: PresentationModel[];
}

interface EditorState {
  presentation: PresentationModel;
  activeSlideId: string;
  selectedElementId: string | null;
  zoom: number;
  gridEnabled: boolean;
  history: HistoryState;

  // navigation
  setActiveSlide: (slideId: string) => void;
  selectElement: (elementId: string | null) => void;
  setZoom: (zoom: number) => void;
  toggleGrid: () => void;

  // presentation-level
  loadPresentation: (presentation: PresentationModel) => void;
  renamePresentation: (title: string) => void;
  setTheme: (theme: Partial<PresentationTheme>) => void;

  // slides
  addSlide: (afterSlideId?: string) => void;
  duplicateSlide: (slideId: string) => void;
  removeSlide: (slideId: string) => void;
  reorderSlides: (orderedIds: string[]) => void;
  setSlideBackground: (slideId: string, value: string) => void;
  setSlides: (slides: SlideModel[]) => void;

  // elements
  addElement: (slideId: string, element: SlideElementModel) => void;
  updateElement: (slideId: string, elementId: string, patch: Partial<SlideElementModel>) => void;
  updateElementProps: (slideId: string, elementId: string, propsPatch: Record<string, unknown>) => void;
  removeElement: (slideId: string, elementId: string) => void;
  bringToFront: (slideId: string, elementId: string) => void;

  // history
  commit: () => void;
  undo: () => void;
  redo: () => void;
}

const INDEX_KEY = 'phd:index';
const presentationKey = (id: string) => `phd:presentation:${id}`;

export interface PresentationIndexEntry {
  id: string;
  title: string;
  templateKey?: string;
  updatedAt: string;
}

function readIndex(): PresentationIndexEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    return raw ? (JSON.parse(raw) as PresentationIndexEntry[]) : [];
  } catch {
    return [];
  }
}

function persist(presentation: PresentationModel) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(presentationKey(presentation.id), JSON.stringify(presentation));
    const index = readIndex().filter((e) => e.id !== presentation.id);
    index.unshift({
      id: presentation.id,
      title: presentation.title,
      templateKey: presentation.templateKey,
      updatedAt: presentation.updatedAt,
    });
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    // stockage plein ou indisponible — non bloquant pour l'édition
  }
}

export function persistPresentationToLocal(presentation: PresentationModel) {
  persist(presentation);
}

export function listPersistedPresentations(): PresentationIndexEntry[] {
  return readIndex().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function loadPresentationById(id: string): PresentationModel | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(presentationKey(id));
    return raw ? (JSON.parse(raw) as PresentationModel) : null;
  } catch {
    return null;
  }
}

export function deletePersistedPresentation(id: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(presentationKey(id));
  window.localStorage.setItem(INDEX_KEY, JSON.stringify(readIndex().filter((e) => e.id !== id)));
}

export const useEditorStore = create<EditorState>((set, get) => ({
  presentation: emptyPresentation('Présentation sans titre'),
  activeSlideId: '',
  selectedElementId: null,
  zoom: 0.75,
  gridEnabled: true,
  history: { past: [], future: [] },

  setActiveSlide: (slideId) => set({ activeSlideId: slideId, selectedElementId: null }),
  selectElement: (elementId) => set({ selectedElementId: elementId }),
  setZoom: (zoom) => set({ zoom: Math.min(2, Math.max(0.25, zoom)) }),
  toggleGrid: () => set((s) => ({ gridEnabled: !s.gridEnabled })),

  loadPresentation: (presentation) =>
    set({
      presentation,
      activeSlideId: presentation.slides[0]?.id ?? '',
      selectedElementId: null,
      history: { past: [], future: [] },
    }),

  renamePresentation: (title) =>
    set((s) => ({ presentation: { ...s.presentation, title, updatedAt: new Date().toISOString() } })),

  setTheme: (theme) =>
    set((s) => ({
      presentation: { ...s.presentation, theme: { ...s.presentation.theme, ...theme }, updatedAt: new Date().toISOString() },
    })),

  addSlide: (afterSlideId) =>
    set((s) => {
      const slides = [...s.presentation.slides];
      const insertAt = afterSlideId ? slides.findIndex((sl) => sl.id === afterSlideId) + 1 : slides.length;
      const newSlide = emptySlide(insertAt);
      slides.splice(insertAt, 0, newSlide);
      const reordered = slides.map((sl, i) => ({ ...sl, order: i }));
      get().commit();
      return {
        presentation: { ...s.presentation, slides: reordered, updatedAt: new Date().toISOString() },
        activeSlideId: newSlide.id,
      };
    }),

  duplicateSlide: (slideId) =>
    set((s) => {
      const idx = s.presentation.slides.findIndex((sl) => sl.id === slideId);
      if (idx === -1) return s;
      const original = s.presentation.slides[idx];
      const clone: SlideModel = {
        ...original,
        id: uid('slide'),
        elements: original.elements.map((el) => ({ ...el, id: uid('el') })),
      };
      const slides = [...s.presentation.slides];
      slides.splice(idx + 1, 0, clone);
      get().commit();
      return {
        presentation: { ...s.presentation, slides: slides.map((sl, i) => ({ ...sl, order: i })), updatedAt: new Date().toISOString() },
        activeSlideId: clone.id,
      };
    }),

  removeSlide: (slideId) =>
    set((s) => {
      if (s.presentation.slides.length <= 1) return s;
      const slides = s.presentation.slides.filter((sl) => sl.id !== slideId).map((sl, i) => ({ ...sl, order: i }));
      get().commit();
      return {
        presentation: { ...s.presentation, slides, updatedAt: new Date().toISOString() },
        activeSlideId: s.activeSlideId === slideId ? slides[0]?.id ?? '' : s.activeSlideId,
      };
    }),

  reorderSlides: (orderedIds) =>
    set((s) => {
      const byId = new Map(s.presentation.slides.map((sl) => [sl.id, sl]));
      const slides = orderedIds.map((id, i) => ({ ...byId.get(id)!, order: i })).filter(Boolean);
      get().commit();
      return { presentation: { ...s.presentation, slides, updatedAt: new Date().toISOString() } };
    }),

  setSlideBackground: (slideId, value) =>
    set((s) => ({
      presentation: {
        ...s.presentation,
        slides: s.presentation.slides.map((sl) => (sl.id === slideId ? { ...sl, background: { type: 'color', value } } : sl)),
        updatedAt: new Date().toISOString(),
      },
    })),

  setSlides: (slides) => set((s) => ({ presentation: { ...s.presentation, slides, updatedAt: new Date().toISOString() } })),

  addElement: (slideId, element) =>
    set((s) => {
      get().commit();
      return {
        presentation: {
          ...s.presentation,
          slides: s.presentation.slides.map((sl) => (sl.id === slideId ? { ...sl, elements: [...sl.elements, element] } : sl)),
          updatedAt: new Date().toISOString(),
        },
        selectedElementId: element.id,
      };
    }),

  updateElement: (slideId, elementId, patch) =>
    set((s) => ({
      presentation: {
        ...s.presentation,
        slides: s.presentation.slides.map((sl) =>
          sl.id === slideId
            ? { ...sl, elements: sl.elements.map((el) => (el.id === elementId ? ({ ...el, ...patch } as SlideElementModel) : el)) }
            : sl,
        ),
        updatedAt: new Date().toISOString(),
      },
    })),

  updateElementProps: (slideId, elementId, propsPatch) =>
    set((s) => ({
      presentation: {
        ...s.presentation,
        slides: s.presentation.slides.map((sl) =>
          sl.id === slideId
            ? {
                ...sl,
                elements: sl.elements.map((el) =>
                  el.id === elementId ? ({ ...el, props: { ...el.props, ...propsPatch } } as SlideElementModel) : el,
                ),
              }
            : sl,
        ),
        updatedAt: new Date().toISOString(),
      },
    })),

  removeElement: (slideId, elementId) =>
    set((s) => {
      get().commit();
      return {
        presentation: {
          ...s.presentation,
          slides: s.presentation.slides.map((sl) =>
            sl.id === slideId ? { ...sl, elements: sl.elements.filter((el) => el.id !== elementId) } : sl,
          ),
          updatedAt: new Date().toISOString(),
        },
        selectedElementId: null,
      };
    }),

  bringToFront: (slideId, elementId) =>
    set((s) => {
      const slide = s.presentation.slides.find((sl) => sl.id === slideId);
      const maxZ = slide ? Math.max(0, ...slide.elements.map((el) => el.zIndex)) : 0;
      return {
        presentation: {
          ...s.presentation,
          slides: s.presentation.slides.map((sl) =>
            sl.id === slideId
              ? { ...sl, elements: sl.elements.map((el) => (el.id === elementId ? { ...el, zIndex: maxZ + 1 } : el)) }
              : sl,
          ),
        },
      };
    }),

  commit: () =>
    set((s) => ({
      history: { past: [...s.history.past.slice(-49), s.presentation], future: [] },
    })),

  undo: () =>
    set((s) => {
      const prev = s.history.past.at(-1);
      if (!prev) return s;
      return {
        presentation: prev,
        history: { past: s.history.past.slice(0, -1), future: [s.presentation, ...s.history.future] },
      };
    }),

  redo: () =>
    set((s) => {
      const next = s.history.future[0];
      if (!next) return s;
      return {
        presentation: next,
        history: { past: [...s.history.past, s.presentation], future: s.history.future.slice(1) },
      };
    }),
}));

// Auto-persistance locale (MVP sans backend) — throttlée via microtask.
let persistScheduled = false;
useEditorStore.subscribe((state) => {
  if (persistScheduled) return;
  persistScheduled = true;
  queueMicrotask(() => {
    persist(state.presentation);
    persistScheduled = false;
  });
});

export { SLIDE_WIDTH, SLIDE_HEIGHT };
