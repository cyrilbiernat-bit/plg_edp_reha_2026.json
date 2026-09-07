'use client';

// Export PDF/PNG côté client par capture DOM du canvas de la slide active
// (ou de toutes les slides successivement). Fidélité pixel-perfect avec ce
// qui est affiché à l'écran — approche pragmatique pour le MVP ; un rendu
// serveur (Playwright headless) est prévu en Phase Enterprise pour un
// export haute fidélité sans dépendre du navigateur de l'utilisateur
// (voir docs/ROADMAP.md).

import { toPng } from 'html-to-image';
import jsPDF from 'jspdf';

export async function exportNodeToPng(node: HTMLElement, filename: string) {
  const dataUrl = await toPng(node, { pixelRatio: 2, cacheBust: true });
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

export async function exportNodesToPdf(nodes: HTMLElement[], filename: string) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [1280, 720] });
  for (let i = 0; i < nodes.length; i++) {
    const dataUrl = await toPng(nodes[i], { pixelRatio: 2, cacheBust: true });
    if (i > 0) pdf.addPage([1280, 720], 'landscape');
    pdf.addImage(dataUrl, 'PNG', 0, 0, 1280, 720);
  }
  pdf.save(filename);
}

/** Format carré recadré, prêt pour publication LinkedIn. */
export async function exportNodeToLinkedInImage(node: HTMLElement, filename: string) {
  const dataUrl = await toPng(node, { pixelRatio: 2, cacheBust: true, canvasWidth: 1200, canvasHeight: 1200 });
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.click();
}
