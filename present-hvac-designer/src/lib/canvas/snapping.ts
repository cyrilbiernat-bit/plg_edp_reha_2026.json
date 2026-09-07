import { SLIDE_HEIGHT, SLIDE_WIDTH, type SlideElementModel } from '@/lib/types';

export const GRID_SIZE = 20;
export const SNAP_THRESHOLD = 6; // px, en espace non zoomé

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SnapResult {
  x: number;
  y: number;
  verticalGuides: number[];
  horizontalGuides: number[];
}

function candidateXs(box: Box): number[] {
  return [box.x, box.x + box.width / 2, box.x + box.width];
}
function candidateYs(box: Box): number[] {
  return [box.y, box.y + box.height / 2, box.y + box.height];
}

/**
 * Calcule un magnétisme de `box` (en cours de déplacement, à la position
 * proposée) contre : la grille, les bords/centres des autres éléments et
 * les bords/centre de la slide. Retourne la position ajustée et les lignes
 * de guidage à afficher.
 */
export function snapBox(box: Box, others: SlideElementModel[], gridEnabled: boolean): SnapResult {
  const targetsX = new Set<number>([0, SLIDE_WIDTH / 2, SLIDE_WIDTH]);
  const targetsY = new Set<number>([0, SLIDE_HEIGHT / 2, SLIDE_HEIGHT]);
  for (const el of others) {
    candidateXs(el).forEach((v) => targetsX.add(v));
    candidateYs(el).forEach((v) => targetsY.add(v));
  }

  let bestDx = gridEnabled ? SNAP_THRESHOLD + 1 : Infinity;
  let snappedX = box.x;
  const verticalGuides: number[] = [];
  for (const cx of candidateXs(box)) {
    for (const t of targetsX) {
      const d = Math.abs(cx - t);
      if (d <= SNAP_THRESHOLD && d < bestDx) {
        bestDx = d;
        snappedX = box.x + (t - cx);
      }
    }
  }
  if (snappedX !== box.x) {
    for (const cx of candidateXs({ ...box, x: snappedX })) {
      if ([...targetsX].some((t) => Math.abs(cx - t) < 0.5)) verticalGuides.push(cx);
    }
  } else if (gridEnabled) {
    snappedX = Math.round(box.x / GRID_SIZE) * GRID_SIZE;
  }

  let bestDy = gridEnabled ? SNAP_THRESHOLD + 1 : Infinity;
  let snappedY = box.y;
  const horizontalGuides: number[] = [];
  for (const cy of candidateYs(box)) {
    for (const t of targetsY) {
      const d = Math.abs(cy - t);
      if (d <= SNAP_THRESHOLD && d < bestDy) {
        bestDy = d;
        snappedY = box.y + (t - cy);
      }
    }
  }
  if (snappedY !== box.y) {
    for (const cy of candidateYs({ ...box, y: snappedY })) {
      if ([...targetsY].some((t) => Math.abs(cy - t) < 0.5)) horizontalGuides.push(cy);
    }
  } else if (gridEnabled) {
    snappedY = Math.round(box.y / GRID_SIZE) * GRID_SIZE;
  }

  return { x: snappedX, y: snappedY, verticalGuides, horizontalGuides };
}
