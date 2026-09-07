// Modèle de données du canvas — miroir applicatif du schéma Prisma
// (SlideElement.props est du JSON libre côté DB ; ici on le type strictement).

export type ElementType = 'text' | 'image' | 'icon' | 'shape' | 'table' | 'diagram' | 'chart';

export interface BaseElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  locked?: boolean;
}

export interface TextProps {
  text: string;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700 | 800;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  isTitle?: boolean;
}
export interface TextElement extends BaseElement {
  type: 'text';
  props: TextProps;
}

export interface ImageProps {
  src: string;
  fit: 'cover' | 'contain';
  radius: number;
}
export interface ImageElement extends BaseElement {
  type: 'image';
  props: ImageProps;
}

export interface IconProps {
  libraryKey: string; // référence vers HVAC_LIBRARY[].key
  color: string;
  view: '2d' | 'iso';
}
export interface IconElement extends BaseElement {
  type: 'icon';
  props: IconProps;
}

export interface ShapeProps {
  kind: 'rect' | 'ellipse' | 'line' | 'arrow';
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius?: number;
}
export interface ShapeElement extends BaseElement {
  type: 'shape';
  props: ShapeProps;
}

export interface TableProps {
  columns: string[];
  rows: string[][];
  headerColor: string;
}
export interface TableElement extends BaseElement {
  type: 'table';
  props: TableProps;
}

export interface DiagramNode {
  id: string;
  label: string;
  libraryKey?: string;
  x: number;
  y: number;
}
export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  kind: 'hydraulic' | 'aeraulic' | 'electric';
}
export interface DiagramProps {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  variant: 'hydraulic' | 'aeraulic';
}
export interface DiagramElement extends BaseElement {
  type: 'diagram';
  props: DiagramProps;
}

export interface ChartProps {
  kind: 'bar' | 'donut' | 'line';
  labels: string[];
  values: number[];
  unit?: string;
}
export interface ChartElement extends BaseElement {
  type: 'chart';
  props: ChartProps;
}

export type SlideElementModel =
  | TextElement
  | ImageElement
  | IconElement
  | ShapeElement
  | TableElement
  | DiagramElement
  | ChartElement;

export interface SlideBackground {
  type: 'color' | 'gradient';
  value: string; // couleur CSS ou gradient CSS
}

export interface SlideModel {
  id: string;
  order: number;
  layoutKey?: string;
  background: SlideBackground;
  notes?: string;
  elements: SlideElementModel[];
}

export interface PresentationTheme {
  mode: 'light' | 'dark';
  colorPrimary: string;
  colorSecondary: string;
  colorAccent: string;
  fontHeading: string;
  fontBody: string;
}

export interface PresentationModel {
  id: string;
  title: string;
  templateKey?: string;
  theme: PresentationTheme;
  slides: SlideModel[];
  updatedAt: string;
}

export const DEFAULT_THEME: PresentationTheme = {
  mode: 'light',
  colorPrimary: '#0B5FFF',
  colorSecondary: '#0A2540',
  colorAccent: '#00C2A8',
  fontHeading: 'Inter',
  fontBody: 'Inter',
};

export const SLIDE_WIDTH = 1280; // px, ratio 16:9 @ base 720p pour le canvas
export const SLIDE_HEIGHT = 720;

// ---- IA de rédaction ----------------------------------------------------

export interface RewriteResult {
  courte: string;
  soutenance: string;
  commerciale: string;
  impact: string;
}

// ---- Assistants métier ---------------------------------------------------

export interface CTAAssistantInput {
  debitM3h: number;
  tempSoufflage: number;
  tempExtraction: number;
  rendementRoue: number; // 0-1
}

export interface ECSAssistantInput {
  besoinJournalierLitres: number;
  temperatureConsigne: number;
  volumeStockageLitres: number;
}

export interface PACAssistantInput {
  puissanceKw: number;
  regimeEauDepart: number;
  regimeEauRetour: number;
  cop: number;
}
