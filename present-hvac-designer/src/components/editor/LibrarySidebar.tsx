'use client';

import { useMemo, useState } from 'react';
import { LIBRARY_CATEGORIES, HVAC_LIBRARY, type LibraryCategoryKey } from '@/lib/hvac-library/catalog';
import { HvacIcon } from '@/lib/hvac-library/icons';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function LibrarySidebar() {
  const [activeCategory, setActiveCategory] = useState<LibraryCategoryKey>('CTA');
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const base = HVAC_LIBRARY.filter((i) => i.category === activeCategory);
    if (!query.trim()) return base;
    const q = query.toLowerCase();
    return HVAC_LIBRARY.filter((i) => i.label.toLowerCase().includes(q) || i.tags.some((t) => t.includes(q)));
  }, [activeCategory, query]);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-card">
      <div className="border-b border-border p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Bibliothèque métiers</p>
        <Input placeholder="Rechercher un équipement…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border p-2">
        {LIBRARY_CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            onClick={() => {
              setActiveCategory(cat.key);
              setQuery('');
            }}
            className={cn(
              'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
              activeCategory === cat.key && !query ? 'text-white' : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
            style={activeCategory === cat.key && !query ? { background: cat.color } : undefined}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="grid flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3">
        {items.map((item) => (
          <div
            key={item.key}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-hvac-library-item', JSON.stringify({ key: item.key }));
              e.dataTransfer.effectAllowed = 'copy';
            }}
            title={item.description}
            className="flex cursor-grab flex-col items-center gap-1.5 rounded-md border border-border bg-background p-2.5 text-center transition-colors hover:border-primary/50 hover:bg-primary/5 active:cursor-grabbing"
          >
            <HvacIcon iconKey={item.iconKey} className="h-7 w-7 text-primary" />
            <span className="text-[10px] font-medium leading-tight text-foreground">{item.label}</span>
          </div>
        ))}
        {items.length === 0 && <p className="col-span-2 py-6 text-center text-xs text-muted-foreground">Aucun résultat.</p>}
      </div>

      <div className="border-t border-border p-2.5 text-[10px] text-muted-foreground">
        Glissez un élément sur la slide pour l&apos;ajouter.
      </div>
    </aside>
  );
}
