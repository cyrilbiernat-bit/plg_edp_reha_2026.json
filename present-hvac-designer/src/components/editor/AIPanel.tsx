'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useEditorStore } from '@/lib/store/editor-store';
import { SLIDE_WIDTH, type RewriteResult, type TextElement, type DiagramElement } from '@/lib/types';
import { uid } from '@/lib/utils';
import { buildSlideFromSpec, type AISlideSpec } from '@/lib/ai/build-slides';
import { Input } from '@/components/ui/input';
import type { CTAAssistantInput, ECSAssistantInput, PACAssistantInput } from '@/lib/types';
import type { CTAAssistantOutput, ECSAssistantOutput, PACAssistantOutput } from '@/lib/assistants/formulas';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data as T;
}

export function AIPanel() {
  const activeSlideId = useEditorStore((s) => s.activeSlideId);
  const addElement = useEditorStore((s) => s.addElement);
  const setSlides = useEditorStore((s) => s.setSlides);
  const presentation = useEditorStore((s) => s.presentation);
  const commit = useEditorStore((s) => s.commit);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Assistant IA</p>
      </div>
      <Tabs defaultValue="rewrite" className="flex flex-1 flex-col overflow-hidden">
        <TabsList className="mx-3 mt-2">
          <TabsTrigger value="rewrite">Rédaction</TabsTrigger>
          <TabsTrigger value="slides">Slides</TabsTrigger>
          <TabsTrigger value="synoptic">Synoptique</TabsTrigger>
          <TabsTrigger value="assistants">Assistants</TabsTrigger>
        </TabsList>
        <div className="flex-1 overflow-y-auto p-3">
          <TabsContent value="rewrite">
            <RewriteTab activeSlideId={activeSlideId} addElement={addElement} commit={commit} />
          </TabsContent>
          <TabsContent value="slides">
            <SlidesTab presentation={presentation} setSlides={setSlides} commit={commit} />
          </TabsContent>
          <TabsContent value="assistants">
            <AssistantsTab activeSlideId={activeSlideId} addElement={addElement} commit={commit} />
          </TabsContent>
          <TabsContent value="synoptic">
            <SynopticTab activeSlideId={activeSlideId} addElement={addElement} commit={commit} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function RewriteTab({
  activeSlideId,
  addElement,
  commit,
}: {
  activeSlideId: string;
  addElement: (slideId: string, el: TextElement) => void;
  commit: () => void;
}) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RewriteResult | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const data = await postJson<RewriteResult>('/api/ai/rewrite', { text });
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }

  function insert(value: string, fontSize: number, weight: TextElement['props']['fontWeight']) {
    addElement(activeSlideId, {
      id: uid('el'),
      type: 'text',
      x: 100,
      y: 100,
      width: SLIDE_WIDTH - 200,
      height: 60,
      rotation: 0,
      zIndex: 10,
      props: { text: value, fontSize, fontWeight: weight, color: '#0A2540', align: 'left', lineHeight: 1.2 },
    });
    commit();
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Texte technique source</Label>
        <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Collez ici un paragraphe de CCTP, notice ou mémoire technique…" />
      </div>
      <Button size="sm" className="w-full" disabled={!text.trim() || loading} onClick={generate}>
        {loading ? 'Génération…' : 'Générer les 4 versions'}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {result && (
        <div className="space-y-2 pt-2">
          {(
            [
              ['courte', 'Version courte', 20, 700],
              ['soutenance', 'Version soutenance', 16, 600],
              ['commerciale', 'Version commerciale', 16, 500],
              ['impact', 'Version impact', 24, 800],
            ] as const
          ).map(([key, label, fontSize, weight]) => (
            <div key={key} className="rounded-md border border-border p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground">{label}</span>
                <button
                  className="text-[10px] font-medium text-primary hover:underline"
                  onClick={() => insert(result[key], fontSize, weight as TextElement['props']['fontWeight'])}
                >
                  Insérer
                </button>
              </div>
              <p className="text-xs text-foreground">{result[key]}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SlidesTab({
  presentation,
  setSlides,
  commit,
}: {
  presentation: ReturnType<typeof useEditorStore.getState>['presentation'];
  setSlides: (slides: typeof presentation.slides) => void;
  commit: () => void;
}) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<AISlideSpec[] | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const data = await postJson<{ slides: AISlideSpec[] }>('/api/ai/generate-slides', { text });
      setPreview(data.slides);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }

  function applyToPresentation() {
    if (!preview) return;
    commit();
    const newSlides = preview.map((spec, i) => buildSlideFromSpec(spec, i));
    setSlides(newSlides);
    setPreview(null);
    setText('');
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>CCTP / notice / mémoire technique (texte libre)</Label>
        <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Collez le contenu du document à structurer en présentation…" />
      </div>
      <Button size="sm" className="w-full" disabled={!text.trim() || loading} onClick={generate}>
        {loading ? 'Analyse du document…' : 'Générer le plan de présentation'}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {preview && (
        <div className="space-y-2 pt-2">
          <p className="text-[11px] text-muted-foreground">{preview.length} slides proposées — remplace la présentation actuelle.</p>
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {preview.map((s, i) => (
              <div key={i} className="rounded-md border border-border p-2 text-xs">
                <p className="font-semibold">{i + 1}. {s.title}</p>
                {s.bullets.slice(0, 3).map((b, bi) => (
                  <p key={bi} className="ml-2 text-muted-foreground">• {b}</p>
                ))}
              </div>
            ))}
          </div>
          <Button size="sm" variant="outline" className="w-full" onClick={applyToPresentation}>
            Créer les slides
          </Button>
        </div>
      )}
    </div>
  );
}

function SynopticTab({
  activeSlideId,
  addElement,
  commit,
}: {
  activeSlideId: string;
  addElement: (slideId: string, el: DiagramElement) => void;
  commit: () => void;
}) {
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const data = await postJson<DiagramElement['props']>('/api/ai/synoptic', { description });
      const width = 900;
      const height = 460;
      addElement(activeSlideId, {
        id: uid('el'),
        type: 'diagram',
        x: (SLIDE_WIDTH - width) / 2,
        y: 160,
        width,
        height,
        rotation: 0,
        zIndex: 5,
        props: data,
      });
      commit();
      setDescription('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Description de l&apos;installation</Label>
        <Textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex : 2 CTA double flux, 3 PAC réversibles, ballon ECS 2000L"
        />
      </div>
      <Button size="sm" className="w-full" disabled={!description.trim() || loading} onClick={generate}>
        {loading ? 'Génération du synoptique…' : 'Générer le synoptique'}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-[11px] text-muted-foreground">Le synoptique est ajouté directement sur la slide active, modifiable ensuite comme tout élément.</p>
    </div>
  );
}

type AssistantKind = 'CTA' | 'ECS' | 'PAC';

function AssistantsTab({
  activeSlideId,
  addElement,
  commit,
}: {
  activeSlideId: string;
  addElement: (slideId: string, el: TextElement) => void;
  commit: () => void;
}) {
  const [kind, setKind] = useState<AssistantKind>('CTA');
  const [cta, setCta] = useState<CTAAssistantInput>({ debitM3h: 8000, tempSoufflage: 18, tempExtraction: 24, rendementRoue: 0.78 });
  const [ecs, setEcs] = useState<ECSAssistantInput>({ besoinJournalierLitres: 3000, temperatureConsigne: 55, volumeStockageLitres: 2000 });
  const [pac, setPac] = useState<PACAssistantInput>({ puissanceKw: 120, regimeEauDepart: 45, regimeEauRetour: 40, cop: 4.2 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<Record<string, number> | null>(null);

  async function run() {
    setLoading(true);
    setError(null);
    try {
      const input = kind === 'CTA' ? cta : kind === 'ECS' ? ecs : pac;
      const data = await postJson<{ output: CTAAssistantOutput | ECSAssistantOutput | PACAssistantOutput }>('/api/assistants', {
        kind,
        input,
      });
      setOutput(data.output as unknown as Record<string, number>);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }

  function insertSummary() {
    if (!output) return;
    const lines = Object.entries(output).map(([k, v]) => `${k} : ${v}`);
    addElement(activeSlideId, {
      id: uid('el'),
      type: 'text',
      x: 100,
      y: 100,
      width: 420,
      height: 160,
      rotation: 0,
      zIndex: 10,
      props: { text: lines.join('\n'), fontSize: 14, fontWeight: 500, color: '#0A2540', align: 'left', lineHeight: 1.6 },
    });
    commit();
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        {(['CTA', 'ECS', 'PAC'] as const).map((k) => (
          <Button key={k} size="sm" variant={kind === k ? 'default' : 'outline'} onClick={() => { setKind(k); setOutput(null); }}>
            {k}
          </Button>
        ))}
      </div>

      {kind === 'CTA' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Débit (m³/h)" value={cta.debitM3h} onChange={(v) => setCta({ ...cta, debitM3h: v })} />
          <Field label="Rendement roue" value={cta.rendementRoue} step={0.01} onChange={(v) => setCta({ ...cta, rendementRoue: v })} />
          <Field label="T° soufflage (°C)" value={cta.tempSoufflage} onChange={(v) => setCta({ ...cta, tempSoufflage: v })} />
          <Field label="T° extraction (°C)" value={cta.tempExtraction} onChange={(v) => setCta({ ...cta, tempExtraction: v })} />
        </div>
      )}
      {kind === 'ECS' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Besoin (L/j)" value={ecs.besoinJournalierLitres} onChange={(v) => setEcs({ ...ecs, besoinJournalierLitres: v })} />
          <Field label="T° consigne (°C)" value={ecs.temperatureConsigne} onChange={(v) => setEcs({ ...ecs, temperatureConsigne: v })} />
          <Field label="Stockage (L)" value={ecs.volumeStockageLitres} onChange={(v) => setEcs({ ...ecs, volumeStockageLitres: v })} />
        </div>
      )}
      {kind === 'PAC' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Puissance (kW)" value={pac.puissanceKw} onChange={(v) => setPac({ ...pac, puissanceKw: v })} />
          <Field label="COP" value={pac.cop} step={0.1} onChange={(v) => setPac({ ...pac, cop: v })} />
          <Field label="Départ (°C)" value={pac.regimeEauDepart} onChange={(v) => setPac({ ...pac, regimeEauDepart: v })} />
          <Field label="Retour (°C)" value={pac.regimeEauRetour} onChange={(v) => setPac({ ...pac, regimeEauRetour: v })} />
        </div>
      )}

      <Button size="sm" className="w-full" disabled={loading} onClick={run}>
        {loading ? 'Calcul…' : 'Calculer'}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {output && (
        <div className="space-y-1 rounded-md border border-border p-2.5 text-xs">
          {Object.entries(output).map(([k, v]) => (
            <div key={k} className="flex justify-between">
              <span className="text-muted-foreground">{k}</span>
              <span className="font-medium">{v}</span>
            </div>
          ))}
          <Button size="sm" variant="outline" className="mt-2 w-full" onClick={insertSummary}>
            Insérer sur la slide
          </Button>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, step }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input type="number" step={step ?? 1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}
