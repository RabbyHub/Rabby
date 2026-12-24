import React, { useRef, useState } from 'react';
const key = 'terminal-perps-top-height-v1';
const clamp = (n: number) => Math.max(360, Math.min(760, Math.round(n)));
export function useSplitHeight() {
  return useState(() => {
    const saved = Number(localStorage.getItem(key));
    return saved && Number.isFinite(saved) ? clamp(saved) : 530;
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
  const start = useRef(0);
  function save(n: number) {
    onChange(clamp(n));
    localStorage.setItem(key, String(clamp(n)));
  }
  return (
    <>
      <div className="flex h-(--term-top) min-h-0 shrink-0 gap-6">{top}</div>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-valuemin={360}
        aria-valuemax={760}
        aria-valuenow={height}
        className="h-6 shrink-0 cursor-row-resize touch-none rounded-[4px] hover:bg-term-brand-2 focus-visible:bg-term-brand-2"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            save(height + (e.key === 'ArrowUp' ? -10 : 10));
          }
        }}
        onDoubleClick={() => save(530)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = e.clientY - height;
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            onChange(clamp(e.clientY - start.current));
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            save(e.clientY - start.current);
        }}
      />
      <div className="relative min-h-[220px] flex-1">
        <div className="absolute inset-0 flex min-h-0 flex-col">{bottom}</div>
      </div>
    </>
  );
}
