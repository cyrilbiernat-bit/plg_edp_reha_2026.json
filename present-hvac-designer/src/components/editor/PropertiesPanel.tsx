'use client';

import { useEditorStore } from '@/lib/store/editor-store';
import { Label } from '@/components/ui/label';
import { Input, Textarea } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function PropertiesPanel() {
  const presentation = useEditorStore((s) => s.presentation);
  const activeSlideId = useEditorStore((s) => s.activeSlideId);
  const selectedElementId = useEditorStore((s) => s.selectedElementId);
  const updateElement = useEditorStore((s) => s.updateElement);
  const updateElementProps = useEditorStore((s) => s.updateElementProps);
  const removeElement = useEditorStore((s) => s.removeElement);
  const commit = useEditorStore((s) => s.commit);
  const setSlideBackground = useEditorStore((s) => s.setSlideBackground);

  const slide = presentation.slides.find((s) => s.id === activeSlideId);
  const element = slide?.elements.find((el) => el.id === selectedElementId);

  if (!slide) return null;

  if (!element) {
    return (
      <div className="space-y-4 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Slide</p>
        <div className="space-y-1.5">
          <Label>Fond de la slide</Label>
          <input
            type="color"
            value={slide.background.value.startsWith('#') ? slide.background.value : '#ffffff'}
            onChange={(e) => setSlideBackground(slide.id, e.target.value)}
            onBlur={() => commit()}
            className="h-8 w-full rounded-md border border-border"
          />
        </div>
        <p className="pt-2 text-xs text-muted-foreground">Sélectionnez un élément sur la slide pour modifier ses propriétés.</p>
      </div>
    );
  }

  function commitPatch(patch: Record<string, unknown>) {
    if (!element) return;
    updateElement(slide!.id, element.id, patch as Partial<typeof element>);
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{element.type}</p>
        <Button variant="destructive" size="sm" onClick={() => removeElement(slide.id, element.id)}>
          Supprimer
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label>X</Label>
          <Input type="number" value={Math.round(element.x)} onChange={(e) => commitPatch({ x: Number(e.target.value) })} onBlur={commit} />
        </div>
        <div className="space-y-1">
          <Label>Y</Label>
          <Input type="number" value={Math.round(element.y)} onChange={(e) => commitPatch({ y: Number(e.target.value) })} onBlur={commit} />
        </div>
        <div className="space-y-1">
          <Label>Largeur</Label>
          <Input type="number" value={Math.round(element.width)} onChange={(e) => commitPatch({ width: Number(e.target.value) })} onBlur={commit} />
        </div>
        <div className="space-y-1">
          <Label>Hauteur</Label>
          <Input type="number" value={Math.round(element.height)} onChange={(e) => commitPatch({ height: Number(e.target.value) })} onBlur={commit} />
        </div>
      </div>

      {element.type === 'text' && (
        <div className="space-y-2 border-t border-border pt-3">
          <Label>Texte</Label>
          <Textarea
            rows={4}
            value={element.props.text}
            onChange={(e) => updateElementProps(slide.id, element.id, { text: e.target.value })}
            onBlur={commit}
          />
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Taille</Label>
              <Input
                type="number"
                value={element.props.fontSize}
                onChange={(e) => updateElementProps(slide.id, element.id, { fontSize: Number(e.target.value) })}
                onBlur={commit}
              />
            </div>
            <div className="space-y-1">
              <Label>Couleur</Label>
              <input
                type="color"
                value={element.props.color}
                onChange={(e) => updateElementProps(slide.id, element.id, { color: e.target.value })}
                onBlur={commit}
                className="h-8 w-full rounded-md border border-border"
              />
            </div>
          </div>
          <div className="flex gap-1">
            {(['left', 'center', 'right'] as const).map((align) => (
              <Button
                key={align}
                size="sm"
                variant={element.props.align === align ? 'default' : 'outline'}
                onClick={() => {
                  updateElementProps(slide.id, element.id, { align });
                  commit();
                }}
              >
                {align === 'left' ? 'Gauche' : align === 'center' ? 'Centre' : 'Droite'}
              </Button>
            ))}
          </div>
        </div>
      )}

      {element.type === 'icon' && (
        <div className="space-y-2 border-t border-border pt-3">
          <Label>Couleur de l&apos;icône</Label>
          <input
            type="color"
            value={element.props.color}
            onChange={(e) => updateElementProps(slide.id, element.id, { color: e.target.value })}
            onBlur={commit}
            className="h-8 w-full rounded-md border border-border"
          />
        </div>
      )}

      {element.type === 'shape' && (
        <div className="space-y-2 border-t border-border pt-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Remplissage</Label>
              <input
                type="color"
                value={element.props.fill}
                onChange={(e) => updateElementProps(slide.id, element.id, { fill: e.target.value })}
                onBlur={commit}
                className="h-8 w-full rounded-md border border-border"
              />
            </div>
            <div className="space-y-1">
              <Label>Contour</Label>
              <input
                type="color"
                value={element.props.stroke}
                onChange={(e) => updateElementProps(slide.id, element.id, { stroke: e.target.value })}
                onBlur={commit}
                className="h-8 w-full rounded-md border border-border"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
