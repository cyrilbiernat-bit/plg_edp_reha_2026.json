'use client';

import { useRef } from 'react';
import type { SlideElementModel } from '@/lib/types';
import { cn } from '@/lib/utils';
import { HvacIcon } from '@/lib/hvac-library/icons';
import { findLibraryItem } from '@/lib/hvac-library/catalog';

interface Props {
  element: SlideElementModel;
  selected: boolean;
  zoom: number;
  onPointerDownMove: (e: React.PointerEvent) => void;
  onPointerDownResize: (e: React.PointerEvent, handle: ResizeHandle) => void;
  onSelect: () => void;
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const handleCursor: Record<ResizeHandle, string> = {
  nw: 'cursor-nwse-resize',
  n: 'cursor-ns-resize',
  ne: 'cursor-nesw-resize',
  e: 'cursor-ew-resize',
  se: 'cursor-nwse-resize',
  s: 'cursor-ns-resize',
  sw: 'cursor-nesw-resize',
  w: 'cursor-ew-resize',
};

const handlePosition: Record<ResizeHandle, string> = {
  nw: '-top-1 -left-1',
  n: '-top-1 left-1/2 -translate-x-1/2',
  ne: '-top-1 -right-1',
  e: 'top-1/2 -right-1 -translate-y-1/2',
  se: '-bottom-1 -right-1',
  s: '-bottom-1 left-1/2 -translate-x-1/2',
  sw: '-bottom-1 -left-1',
  w: 'top-1/2 -left-1 -translate-y-1/2',
};

function ElementContent({ element }: { element: SlideElementModel }) {
  switch (element.type) {
    case 'text':
      return (
        <div
          className="h-full w-full overflow-hidden whitespace-pre-wrap break-words"
          style={{
            fontSize: element.props.fontSize,
            fontWeight: element.props.fontWeight,
            color: element.props.color,
            textAlign: element.props.align,
            lineHeight: element.props.lineHeight,
          }}
        >
          {element.props.text}
        </div>
      );
    case 'image':
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={element.props.src}
          alt=""
          className="h-full w-full"
          style={{ objectFit: element.props.fit, borderRadius: element.props.radius }}
          draggable={false}
        />
      );
    case 'icon': {
      const item = findLibraryItem(element.props.libraryKey);
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1" style={{ color: element.props.color }}>
          <HvacIcon iconKey={item?.iconKey ?? 'duct'} className="h-[70%] w-[70%]" />
          <span className="text-[10px] font-medium leading-none text-current opacity-80">{item?.label}</span>
        </div>
      );
    }
    case 'shape':
      return (
        <svg className="h-full w-full" preserveAspectRatio="none">
          {element.props.kind === 'ellipse' ? (
            <ellipse
              cx="50%"
              cy="50%"
              rx="50%"
              ry="50%"
              fill={element.props.fill}
              stroke={element.props.stroke}
              strokeWidth={element.props.strokeWidth}
            />
          ) : element.props.kind === 'line' || element.props.kind === 'arrow' ? (
            <line
              x1="0"
              y1="50%"
              x2="100%"
              y2="50%"
              stroke={element.props.stroke}
              strokeWidth={element.props.strokeWidth}
              markerEnd={element.props.kind === 'arrow' ? 'url(#arrowhead)' : undefined}
            />
          ) : (
            <rect
              x="0"
              y="0"
              width="100%"
              height="100%"
              rx={element.props.radius ?? 0}
              fill={element.props.fill}
              stroke={element.props.stroke}
              strokeWidth={element.props.strokeWidth}
            />
          )}
          <defs>
            <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" fill={element.props.stroke} />
            </marker>
          </defs>
        </svg>
      );
    case 'table':
      return (
        <table className="h-full w-full border-collapse overflow-hidden rounded-md text-[11px]">
          <thead>
            <tr>
              {element.props.columns.map((c, i) => (
                <th key={i} className="border border-white/20 px-2 py-1 text-left text-white" style={{ background: element.props.headerColor }}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {element.props.rows.map((row, ri) => (
              <tr key={ri} className={ri % 2 ? 'bg-muted/40' : 'bg-card'}>
                {row.map((cell, ci) => (
                  <td key={ci} className="border border-border px-2 py-1">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'diagram':
      return (
        <svg className="h-full w-full" viewBox={`0 0 ${element.width} ${element.height}`}>
          {element.props.edges.map((edge, i) => {
            const from = element.props.nodes.find((n) => n.id === edge.from);
            const to = element.props.nodes.find((n) => n.id === edge.to);
            if (!from || !to) return null;
            return (
              <line
                key={i}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={edge.kind === 'hydraulic' ? '#F97316' : '#0EA5E9'}
                strokeWidth={2}
                strokeDasharray={edge.kind === 'aeraulic' ? '4 3' : undefined}
              />
            );
          })}
          {element.props.nodes.map((node) => (
            <g key={node.id} transform={`translate(${node.x - 24}, ${node.y - 24})`}>
              <rect width="48" height="48" rx="8" fill="white" stroke="#CBD5E1" />
              <foreignObject width="48" height="48">
                <HvacIcon
                  iconKey={findLibraryItem(node.libraryKey ?? '')?.iconKey ?? 'duct'}
                  className="h-full w-full p-2 text-primary"
                />
              </foreignObject>
              <text x="24" y="62" textAnchor="middle" fontSize="9" fill="#334155">
                {node.label}
              </text>
            </g>
          ))}
        </svg>
      );
    case 'chart':
      return (
        <div className="flex h-full w-full items-end gap-1.5 px-2 pb-2">
          {element.props.values.map((v, i) => {
            const max = Math.max(...element.props.values, 1);
            return (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <div className="w-full rounded-t bg-primary" style={{ height: `${(v / max) * 100}%` }} />
                <span className="text-[9px] text-muted-foreground">{element.props.labels[i]}</span>
              </div>
            );
          })}
        </div>
      );
    default:
      return null;
  }
}

export function SlideElementView({ element, selected, zoom, onPointerDownMove, onPointerDownResize, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={ref}
      className={cn('absolute select-none', selected && 'z-[999]')}
      style={{
        left: element.x,
        top: element.y,
        width: element.width,
        height: element.height,
        transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
        zIndex: element.zIndex,
      }}
      onPointerDown={(e) => {
        onSelect();
        if (!element.locked) onPointerDownMove(e);
      }}
    >
      <div className={cn('h-full w-full', selected && 'outline outline-2 outline-primary outline-offset-2')}>
        <ElementContent element={element} />
      </div>
      {selected &&
        !element.locked &&
        HANDLES.map((h) => (
          <div
            key={h}
            onPointerDown={(e) => {
              e.stopPropagation();
              onPointerDownResize(e, h);
            }}
            className={cn(
              'absolute h-2.5 w-2.5 rounded-sm border border-white bg-primary shadow',
              handleCursor[h],
              handlePosition[h],
            )}
            style={{ transform: `scale(${1 / zoom})` }}
          />
        ))}
    </div>
  );
}
