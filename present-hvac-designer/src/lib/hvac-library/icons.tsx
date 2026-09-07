import type { SVGProps } from 'react';

// Icônes schématiques de la bibliothèque métier — style trait unique
// (24x24, stroke=currentColor), pensées pour rester lisibles à petite
// taille dans la sidebar comme posées en grand sur un synoptique.
// Remplaçables 1:1 par des assets PNG/SVG/3D réels sans changer l'API
// (voir catalog.ts: `iconKey`).

type IconProps = SVGProps<SVGSVGElement>;

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Icon({ children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg {...base} {...props}>
      {children}
    </svg>
  );
}

const ICONS: Record<string, (props: IconProps) => JSX.Element> = {
  ahu: (p) => (
    <Icon {...p}>
      <rect x="2" y="7" width="20" height="10" rx="1.5" />
      <line x1="7" y1="7" x2="7" y2="17" />
      <line x1="12" y1="7" x2="12" y2="17" />
      <line x1="17" y1="7" x2="17" y2="17" />
      <path d="M2 12h4M22 12h-4" />
    </Icon>
  ),
  rooftop: (p) => (
    <Icon {...p}>
      <rect x="3" y="9" width="18" height="9" rx="1.5" />
      <path d="M3 9l9-5 9 5" />
      <circle cx="12" cy="13.5" r="2" />
    </Icon>
  ),
  wheel: (p) => (
    <Icon {...p}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3L6.3 17.7" />
    </Icon>
  ),
  'coil-hot': (p) => (
    <Icon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M8 4v16M12 4v16M16 4v16" stroke="#F97316" />
    </Icon>
  ),
  'coil-cold': (p) => (
    <Icon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M8 4v16M12 4v16M16 4v16" stroke="#0EA5E9" />
    </Icon>
  ),
  duct: (p) => (
    <Icon {...p}>
      <rect x="2" y="9" width="20" height="6" rx="1" />
      <line x1="6" y1="9" x2="6" y2="15" />
      <line x1="18" y1="9" x2="18" y2="15" />
    </Icon>
  ),
  diffuser: (p) => (
    <Icon {...p}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </Icon>
  ),
  damper: (p) => (
    <Icon {...p}>
      <rect x="3" y="8" width="18" height="8" rx="1" />
      <line x1="6" y1="10" x2="18" y2="14" />
    </Icon>
  ),
  vav: (p) => (
    <Icon {...p}>
      <rect x="4" y="6" width="16" height="12" rx="1.5" />
      <path d="M8 10l4 4 4-4" />
    </Icon>
  ),
  fan: (p) => (
    <Icon {...p}>
      <circle cx="12" cy="12" r="2" />
      <path d="M12 10c0-3 2-6 5-6s3 4 0 6M12 14c0 3-2 6-5 6s-3-4 0-6M10 12c-3 0-6-2-6-5s4-3 6 0M14 12c3 0 6 2 6 5s-4 3-6 0" />
    </Icon>
  ),
  heatpump: (p) => (
    <Icon {...p}>
      <rect x="2" y="6" width="14" height="12" rx="1.5" />
      <path d="M18 10c1.5 0 4 1 4 4s-2.5 4-4 4" />
      <line x1="5" y1="9" x2="5" y2="15" />
      <line x1="9" y1="9" x2="9" y2="15" />
    </Icon>
  ),
  chiller: (p) => (
    <Icon {...p}>
      <rect x="2" y="5" width="20" height="14" rx="1.5" />
      <path d="M7 5v14M12 5v14M17 5v14" />
    </Icon>
  ),
  boiler: (p) => (
    <Icon {...p}>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M9 8c0-1.5 1-2 1-3.5M13 8c0-1.5 1-2 1-3.5" stroke="#F97316" />
      <line x1="6" y1="14" x2="18" y2="14" />
    </Icon>
  ),
  tank: (p) => (
    <Icon {...p}>
      <rect x="7" y="2" width="10" height="20" rx="5" />
      <line x1="7" y1="9" x2="17" y2="9" />
    </Icon>
  ),
  'plate-exchanger': (p) => (
    <Icon {...p}>
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <line x1="8" y1="3" x2="8" y2="21" />
      <line x1="12" y1="3" x2="12" y2="21" />
      <line x1="16" y1="3" x2="16" y2="21" />
    </Icon>
  ),
  pump: (p) => (
    <Icon {...p}>
      <circle cx="10" cy="12" r="6" />
      <path d="M16 12h5l-2-2m2 2l-2 2" />
    </Icon>
  ),
  loop: (p) => (
    <Icon {...p}>
      <path d="M4 12a8 4 0 1 0 16 0 8 4 0 1 0-16 0" />
      <path d="M12 8v8" strokeDasharray="2 2" />
    </Icon>
  ),
  pipe: (p) => (
    <Icon {...p}>
      <path d="M3 8h10a4 4 0 0 1 4 4v4" />
      <circle cx="19" cy="19" r="2" />
    </Icon>
  ),
  filter: (p) => (
    <Icon {...p}>
      <path d="M4 4h16l-6 8v6l-4 2v-8L4 4z" />
    </Icon>
  ),
  turret: (p) => (
    <Icon {...p}>
      <path d="M8 21V9l4-6 4 6v12" />
      <line x1="6" y1="21" x2="18" y2="21" />
      <line x1="8" y1="13" x2="16" y2="13" />
    </Icon>
  ),
  shutter: (p) => (
    <Icon {...p}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <line x1="4" y1="9" x2="20" y2="9" />
      <line x1="4" y1="14" x2="20" y2="14" />
      <line x1="4" y1="19" x2="20" y2="19" />
    </Icon>
  ),
  solar: (p) => (
    <Icon {...p}>
      <rect x="2" y="6" width="20" height="12" rx="1" transform="skewX(-6)" />
      <line x1="8" y1="6" x2="8" y2="18" />
      <line x1="14" y1="6" x2="14" y2="18" />
      <line x1="2" y1="12" x2="22" y2="12" />
    </Icon>
  ),
  bms: (p) => (
    <Icon {...p}>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M7 20h10M12 16v4" />
      <path d="M7 9l3 3 3-4 4 3" />
    </Icon>
  ),
  meter: (p) => (
    <Icon {...p}>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 13l4-4" />
      <path d="M9 5.5V4M15 5.5V4" />
    </Icon>
  ),
};

export function HvacIcon({ iconKey, ...props }: IconProps & { iconKey: string }) {
  const Cmp = ICONS[iconKey] ?? ICONS.duct;
  return <Cmp {...props} />;
}

export const AVAILABLE_ICON_KEYS = Object.keys(ICONS);
