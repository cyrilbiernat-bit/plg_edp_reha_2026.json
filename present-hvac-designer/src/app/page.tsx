'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TEMPLATES } from '@/lib/templates/catalog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/editor/ThemeToggle';
import {
  createPresentation,
  deletePersistedPresentation,
  listPersistedPresentations,
  persistPresentationToLocal,
  type PresentationIndexEntry,
} from '@/lib/store/editor-store';

export default function DashboardPage() {
  const router = useRouter();
  const [recent, setRecent] = useState<PresentationIndexEntry[]>([]);

  useEffect(() => {
    setRecent(listPersistedPresentations());
  }, []);

  function createAndOpen(templateKey?: string, title?: string) {
    const presentation = createPresentation(title ?? 'Présentation sans titre', templateKey);
    persistPresentationToLocal(presentation);
    router.push(`/editor/${presentation.id}`);
  }

  function remove(id: string) {
    deletePersistedPresentation(id);
    setRecent(listPersistedPresentations());
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center justify-between border-b border-border px-8 py-4">
        <div>
          <p className="text-lg font-bold tracking-tight">PRESENT HVAC DESIGNER</p>
          <p className="text-xs text-muted-foreground">Présentations techniques CVC · Plomberie · Désenfumage — assistées par IA</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => createAndOpen()}>
            Présentation vierge
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-8 py-10">
        <section>
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Modèles de présentation</h2>
          <p className="mb-4 text-xs text-muted-foreground">Démarrez depuis une trame métier prête à l&apos;emploi.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map((tpl) => (
              <Card key={tpl.key} className="cursor-pointer transition-shadow hover:shadow-canvas" onClick={() => createAndOpen(tpl.key, tpl.name)}>
                <div className="flex h-28 items-center justify-center rounded-t-lg bg-gradient-to-br from-primary/90 to-accent/80 text-white">
                  <span className="px-4 text-center text-sm font-semibold">{tpl.name}</span>
                </div>
                <CardHeader>
                  <CardTitle>{tpl.name}</CardTitle>
                  <CardDescription>{tpl.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-[11px] text-muted-foreground">{tpl.sections.length} sections · {tpl.sections.slice(0, 3).join(', ')}…</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Présentations récentes</h2>
          {recent.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucune présentation pour l&apos;instant — elle sont sauvegardées automatiquement dans ce navigateur (localStorage) tant que
              la persistance serveur (PostgreSQL/Prisma) n&apos;est pas connectée.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {recent.map((p) => (
                <Card key={p.id} className="group relative">
                  <button className="block w-full text-left" onClick={() => router.push(`/editor/${p.id}`)}>
                    <CardHeader>
                      <CardTitle className="truncate">{p.title}</CardTitle>
                      <CardDescription>{new Date(p.updatedAt).toLocaleString('fr-FR')}</CardDescription>
                    </CardHeader>
                  </button>
                  <button
                    onClick={() => remove(p.id)}
                    className="absolute right-2 top-2 hidden text-[10px] text-destructive group-hover:block"
                  >
                    Supprimer
                  </button>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
