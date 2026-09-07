'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useEditorStore } from '@/lib/store/editor-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from './ThemeToggle';
import { exportNodeToPng, exportNodesToPdf } from '@/lib/export/snapshot';
import { SLIDE_WIDTH } from '@/lib/types';
import type { ShapeElement, TableElement, TextElement } from '@/lib/types';
import { uid } from '@/lib/utils';

export function Toolbar({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement> }) {
  const title = useEditorStore((s) => s.presentation.title);
  const renamePresentation = useEditorStore((s) => s.renamePresentation);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const zoom = useEditorStore((s) => s.zoom);
  const setZoom = useEditorStore((s) => s.setZoom);
  const gridEnabled = useEditorStore((s) => s.gridEnabled);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const presentation = useEditorStore((s) => s.presentation);
  const activeSlideId = useEditorStore((s) => s.activeSlideId);
  const addElement = useEditorStore((s) => s.addElement);
  const commit = useEditorStore((s) => s.commit);
  const [exporting, setExporting] = useState<string | null>(null);

  function insertText() {
    const el: TextElement = {
      id: uid('el'),
      type: 'text',
      x: SLIDE_WIDTH / 2 - 200,
      y: 260,
      width: 400,
      height: 60,
      rotation: 0,
      zIndex: 10,
      props: { text: 'Nouveau texte', fontSize: 20, fontWeight: 600, color: '#0A2540', align: 'left', lineHeight: 1.2 },
    };
    addElement(activeSlideId, el);
    commit();
  }

  function insertShape() {
    const el: ShapeElement = {
      id: uid('el'),
      type: 'shape',
      x: SLIDE_WIDTH / 2 - 100,
      y: 260,
      width: 200,
      height: 140,
      rotation: 0,
      zIndex: 5,
      props: { kind: 'rect', fill: '#0B5FFF', stroke: '#0A2540', strokeWidth: 0, radius: 10 },
    };
    addElement(activeSlideId, el);
    commit();
  }

  function insertTable() {
    const el: TableElement = {
      id: uid('el'),
      type: 'table',
      x: SLIDE_WIDTH / 2 - 220,
      y: 220,
      width: 440,
      height: 160,
      rotation: 0,
      zIndex: 5,
      props: {
        columns: ['Équipement', 'Puissance', 'Rendement'],
        rows: [
          ['CTA 1', '18 kW', '78%'],
          ['CTA 2', '18 kW', '78%'],
        ],
        headerColor: '#0B5FFF',
      },
    };
    addElement(activeSlideId, el);
    commit();
  }

  async function exportPptx() {
    setExporting('pptx');
    try {
      const res = await fetch('/api/export/pptx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(presentation),
      });
      if (!res.ok) throw new Error('Échec export PPTX');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${presentation.title.replace(/\s+/g, '_')}.pptx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Erreur export PPTX');
    } finally {
      setExporting(null);
    }
  }

  async function exportPng() {
    if (!canvasRef.current) return;
    setExporting('png');
    try {
      await exportNodeToPng(canvasRef.current, `${presentation.title.replace(/\s+/g, '_')}.png`);
    } finally {
      setExporting(null);
    }
  }

  async function exportPdf() {
    if (!canvasRef.current) return;
    setExporting('pdf');
    try {
      await exportNodesToPdf([canvasRef.current], `${presentation.title.replace(/\s+/g, '_')}.pdf`);
    } finally {
      setExporting(null);
    }
  }

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-4">
      <Link href="/" className="shrink-0 text-sm font-bold tracking-tight text-primary">
        PHD
      </Link>
      <Input
        value={title}
        onChange={(e) => renamePresentation(e.target.value)}
        className="h-8 max-w-xs border-transparent bg-transparent text-sm font-medium hover:border-border focus-visible:border-border"
      />

      <div className="mx-1 h-6 w-px bg-border" />

      <Button variant="ghost" size="icon" onClick={undo} title="Annuler">
        ↶
      </Button>
      <Button variant="ghost" size="icon" onClick={redo} title="Rétablir">
        ↷
      </Button>

      <div className="mx-1 h-6 w-px bg-border" />

      <Button variant="ghost" size="sm" onClick={() => setZoom(zoom - 0.1)}>
        −
      </Button>
      <span className="w-10 text-center text-xs text-muted-foreground">{Math.round(zoom * 100)}%</span>
      <Button variant="ghost" size="sm" onClick={() => setZoom(zoom + 0.1)}>
        +
      </Button>
      <Button variant={gridEnabled ? 'default' : 'outline'} size="sm" onClick={toggleGrid}>
        Grille
      </Button>

      <div className="mx-1 h-6 w-px bg-border" />

      <Button variant="ghost" size="sm" onClick={insertText} title="Ajouter un texte">
        + Texte
      </Button>
      <Button variant="ghost" size="sm" onClick={insertShape} title="Ajouter une forme">
        + Forme
      </Button>
      <Button variant="ghost" size="sm" onClick={insertTable} title="Ajouter un tableau">
        + Tableau
      </Button>

      <div className="flex-1" />

      <Button variant="outline" size="sm" disabled={exporting === 'png'} onClick={exportPng}>
        {exporting === 'png' ? 'Export…' : 'PNG'}
      </Button>
      <Button variant="outline" size="sm" disabled={exporting === 'pdf'} onClick={exportPdf}>
        {exporting === 'pdf' ? 'Export…' : 'PDF'}
      </Button>
      <Button size="sm" disabled={exporting === 'pptx'} onClick={exportPptx}>
        {exporting === 'pptx' ? 'Export…' : 'Exporter PPTX'}
      </Button>

      <div className="mx-1 h-6 w-px bg-border" />
      <ThemeToggle />
    </header>
  );
}
