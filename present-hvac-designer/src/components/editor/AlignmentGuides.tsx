export interface GuideLines {
  vertical: number[]; // positions x (px, espace slide)
  horizontal: number[]; // positions y (px, espace slide)
}

export function AlignmentGuides({ guides }: { guides: GuideLines }) {
  return (
    <>
      {guides.vertical.map((x, i) => (
        <div
          key={`v-${i}-${x}`}
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent"
          style={{ left: x }}
        />
      ))}
      {guides.horizontal.map((y, i) => (
        <div
          key={`h-${i}-${y}`}
          className="pointer-events-none absolute left-0 right-0 h-px bg-accent"
          style={{ top: y }}
        />
      ))}
    </>
  );
}
