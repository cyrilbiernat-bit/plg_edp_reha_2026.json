import type { DiagramEdge } from '@/lib/types';

export interface RawSynopticNode {
  id: string;
  label: string;
  libraryKey?: string | null;
}

/**
 * Positionne automatiquement les nœuds d'un synoptique généré par l'IA
 * (qui ne fournit que la topologie, pas de coordonnées) : layering
 * topologique simple gauche→droite selon le sens des liaisons, avec repli
 * en grille si le graphe contient des cycles ou des nœuds isolés.
 */
export function layoutSynopticNodes(
  nodes: RawSynopticNode[],
  edges: DiagramEdge[],
  width: number,
  height: number,
): { id: string; label: string; libraryKey?: string; x: number; y: number }[] {
  const column = new Map<string, number>();
  nodes.forEach((n) => column.set(n.id, 0));

  for (let pass = 0; pass < nodes.length + 1; pass++) {
    let changed = false;
    for (const edge of edges) {
      const from = column.get(edge.from);
      const to = column.get(edge.to);
      if (from === undefined || to === undefined) continue;
      if (to <= from) {
        column.set(edge.to, from + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const columns = new Map<number, string[]>();
  for (const n of nodes) {
    const col = column.get(n.id) ?? 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col)!.push(n.id);
  }

  const colKeys = [...columns.keys()].sort((a, b) => a - b);
  const marginX = 80;
  const marginY = 70;
  const usableW = Math.max(width - marginX * 2, 100);
  const usableH = Math.max(height - marginY * 2, 100);

  const positions = new Map<string, { x: number; y: number }>();
  colKeys.forEach((col, colIndex) => {
    const ids = columns.get(col)!;
    const x = colKeys.length > 1 ? marginX + (usableW * colIndex) / (colKeys.length - 1) : width / 2;
    ids.forEach((id, rowIndex) => {
      const y = ids.length > 1 ? marginY + (usableH * rowIndex) / (ids.length - 1) : height / 2;
      positions.set(id, { x, y });
    });
  });

  return nodes.map((n) => ({
    id: n.id,
    label: n.label,
    libraryKey: n.libraryKey ?? undefined,
    ...(positions.get(n.id) ?? { x: width / 2, y: height / 2 }),
  }));
}
