'use client';

import { useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useEditorStore, loadPresentationById, createPresentation } from '@/lib/store/editor-store';
import { Toolbar } from '@/components/editor/Toolbar';
import { LibrarySidebar } from '@/components/editor/LibrarySidebar';
import { Canvas } from '@/components/editor/Canvas';
import { SlidesPanel } from '@/components/editor/SlidesPanel';
import { PropertiesPanel } from '@/components/editor/PropertiesPanel';
import { AIPanel } from '@/components/editor/AIPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function EditorPage() {
  const params = useParams<{ presentationId: string }>();
  const loadPresentation = useEditorStore((s) => s.loadPresentation);
  const loadedRef = useRef(false);
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    const existing = loadPresentationById(params.presentationId);
    if (existing) {
      loadPresentation(existing);
    } else {
      const fresh = createPresentation('Présentation sans titre');
      loadPresentation({ ...fresh, id: params.presentationId });
    }
  }, [params.presentationId, loadPresentation]);

  return (
    <div className="flex h-screen flex-col bg-background">
      <Toolbar canvasRef={canvasRef} />
      <div className="flex flex-1 overflow-hidden">
        <LibrarySidebar />
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-hidden">
            <Canvas canvasRef={canvasRef} />
          </div>
          <SlidesPanel />
        </div>
        <aside className="flex w-80 shrink-0 flex-col border-l border-border bg-card">
          <Tabs defaultValue="properties" className="flex h-full flex-col">
            <TabsList className="m-3">
              <TabsTrigger value="properties">Propriétés</TabsTrigger>
              <TabsTrigger value="ai">Assistant IA</TabsTrigger>
            </TabsList>
            <TabsContent value="properties" className="flex-1 overflow-y-auto">
              <PropertiesPanel />
            </TabsContent>
            <TabsContent value="ai" className="flex-1 overflow-hidden">
              <AIPanel />
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  );
}
