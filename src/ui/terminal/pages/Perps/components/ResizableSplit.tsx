import React, { useRef, useState } from 'react';
import { cn } from '@/ui/utils/cn';

// Aligned with DesktopPerps RIGHT_PANEL_HEIGHT so the left top block and
// TradingPanel share the exact same default height (663px).
export const PERPS_DEFAULT_TOP_HEIGHT = 663;

const STORAGE_KEY = 'terminal-perps-top-height-v2';
const HANDLE_HEIGHT = 6;
const DRAG_THRESHOLD = 3;
const MIN_TOP_RATIO = 0.35;
const MAX_TOP_RATIO = 0.82;

const clampHeight = (n: number, containerHeight = 0) => {
  if (containerHeight > 0) {
    const minH = containerHeight * MIN_TOP_RATIO;
    const maxH = containerHeight * MAX_TOP_RATIO - HANDLE_HEIGHT;
    return Math.round(Math.min(Math.max(n, minH), maxH));
  }
  return Math.max(360, Math.min(820, Math.round(n)));
};

export function useSplitHeight() {
  return useState(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(saved) && saved > 0
      ? clampHeight(saved)
      : PERPS_DEFAULT_TOP_HEIGHT;
  });
}

export function ResizableSplit({
  top,
  bottom,
  height,
  onChange,
}: {
  top: React.ReactNode;
  bottom: React.ReactNode;
  height: number;
  onChange: (n: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startY: number;
    startH: number;
    dragging: boolean;
    latestH: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  function save(n: number) {
    const next = clampHeight(n, containerRef.current?.clientHeight ?? 0);
    onChange(next);
    localStorage.setItem(STORAGE_KEY, String(next));
  }

  return (
    <div ref={containerRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'flex h-(--term-top) min-h-0 shrink-0 gap-6',
          dragging && 'pointer-events-none'
        )}
      >
        {top}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-valuemin={360}
        aria-valuemax={820}
        aria-valuenow={height}
        className={cn(
          'h-6 shrink-0 cursor-row-resize touch-none rounded-[4px] hover:bg-term-brand-2 focus-visible:bg-term-brand-2',
          dragging && 'bg-term-brand-2'
        )}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            save(height + (e.key === 'ArrowUp' ? -10 : 10));
          }
        }}
        onDoubleClick={() => save(PERPS_DEFAULT_TOP_HEIGHT)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startY: e.clientY,
            startH: height,
            dragging: false,
            latestH: height,
          };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          if (!d.dragging) {
            if (Math.abs(e.clientY - d.startY) < DRAG_THRESHOLD) return;
            d.dragging = true;
            setDragging(true);
          }
          const next = clampHeight(
            d.startH + (e.clientY - d.startY),
            containerRef.current?.clientHeight ?? 0
          );
          d.latestH = next;
          onChange(next);
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          if (!d?.dragging) return;
          setDragging(false);
          save(d.latestH);
        }}
        onPointerCancel={() => {
          const d = dragRef.current;
          dragRef.current = null;
          if (!d?.dragging) return;
          setDragging(false);
          save(d.latestH);
        }}
      />
      <div
        className={cn(
          'relative min-h-[220px] flex-1',
          dragging && 'pointer-events-none'
        )}
      >
        <div className="absolute inset-0 flex min-h-0 flex-col">{bottom}</div>
      </div>
    </div>
  );
}
