import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type { CurveChartData } from '@/ui/views/Dashboard/components/BalanceView/useCurve';

type DotColumn = {
  x: number;
  peakY: number;
  peakRow: number;
  value: number;
  timestamp: number;
  direction: 'up' | 'down' | 'flat';
};

const DEFAULT_SVG_WIDTH = 826;
const DEFAULT_SVG_HEIGHT = 94;
const DOT_SIZE = 4;
const DOT_STEP = 6;
const TOOLTIP_DOT_GAP_PX = 16;
const TOOLTIP_ESTIMATED_HEIGHT_PX = 32;
const MIN_Y_SPAN_RATIO = 0.1;
const Y_RANGE_PADDING_MULTIPLIER = 1.16;

const formatShortTime = (timestampSec: number) => {
  const date = new Date(timestampSec * 1000);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const buildColumnPath = (
  svgHeight: number,
  x: number,
  bottomRow: number,
  topRow: number
) => {
  let d = '';
  for (let row = bottomRow; row < topRow; row += 1) {
    const y = svgHeight - DOT_SIZE - row * DOT_STEP;
    d += `M${x} ${y}h${DOT_SIZE}v${DOT_SIZE}h-${DOT_SIZE}Z`;
  }
  return d;
};

export const BalanceDotChart = ({
  chartData,
  hiddenBalance,
}: {
  chartData: CurveChartData;
  hiddenBalance: boolean;
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({
    width: DEFAULT_SVG_WIDTH,
    height: DEFAULT_SVG_HEIGHT,
  });
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const updateSize = (w: number, h: number) => {
      const nextWidth = Math.max(120, Math.floor(w));
      const nextHeight = Math.max(60, Math.floor(h));
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      updateSize(rect.width, rect.height);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        updateSize(width, height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const svgWidth = size.width;
  const svgHeight = size.height;
  const maxColumns = Math.max(24, Math.floor((svgWidth + 2) / DOT_STEP));
  const maxRows = Math.max(8, Math.floor((svgHeight + 2) / DOT_STEP));

  const { columns, bodyPath } = useMemo<{
    columns: DotColumn[];
    bodyPath: string;
  }>(() => {
    const raw = chartData.list;
    if (!raw || raw.length < 2) {
      return { columns: [], bodyPath: '' };
    }

    // Resample evenly onto the dot-matrix grid so columns stay uniformly spaced.
    const count = Math.min(maxColumns, Math.max(24, raw.length));
    const sampled = Array.from({ length: count }, (_, idx) => {
      const rawIdx = Math.round((idx / (count - 1)) * (raw.length - 1));
      return raw[rawIdx];
    });

    const values = sampled.map((p) => p.value);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const rawSpan = rawMax - rawMin;
    const mid = (rawMin + rawMax) / 2;
    // Enforce a minimum 10% relative Y-axis span so tiny fluctuations (e.g. +1%)
    // don't stretch across the full chart height, while larger swings scale cleanly.
    const minSpanFloor = Math.abs(mid) * MIN_Y_SPAN_RATIO;
    const effectiveSpan = Math.max(
      rawSpan * Y_RANGE_PADDING_MULTIPLIER,
      minSpanFloor
    );
    const domainMin = mid - effectiveSpan / 2;

    const cols: DotColumn[] = [];
    let mergedBodyPath = '';

    for (let idx = 0; idx < sampled.length; idx += 1) {
      const pt = sampled[idx];
      const prev = idx > 0 ? sampled[idx - 1].value : pt.value;
      const diff = pt.value - prev;
      const direction: DotColumn['direction'] =
        Math.abs(diff) < 1e-6 ? 'flat' : diff > 0 ? 'up' : 'down';
      const rawRatioY =
        effectiveSpan > 1e-6 ? (pt.value - domainMin) / effectiveSpan : 0.5;
      const clampedY = Math.max(0, Math.min(1, rawRatioY));
      // Reserve rows 1..(maxRows - 1) so every column has a visible base underneath its peak.
      const peakRow = Math.max(
        1,
        Math.min(maxRows - 1, Math.round(1 + clampedY * (maxRows - 2)))
      );
      const colSlot = Math.round(
        (idx / Math.max(1, sampled.length - 1)) * (maxColumns - 1)
      );
      const x = colSlot * DOT_STEP;
      const peakY = svgHeight - DOT_SIZE - peakRow * DOT_STEP;

      mergedBodyPath += buildColumnPath(svgHeight, x, 0, peakRow);
      cols.push({
        x,
        peakY,
        peakRow,
        value: pt.value,
        timestamp: pt.timestamp,
        direction,
      });
    }

    return { columns: cols, bodyPath: mergedBodyPath };
  }, [chartData.list, maxColumns, maxRows, svgHeight]);

  const placeholderPath = useMemo(() => {
    let d = '';
    for (let col = 0; col < maxColumns; col += 1) {
      d += buildColumnPath(svgHeight, col * DOT_STEP, 0, 2);
    }
    return d;
  }, [maxColumns, svgHeight]);

  const hoveredSample =
    hoveredIndex !== null && columns[hoveredIndex]
      ? columns[hoveredIndex]
      : null;

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!columns.length || hiddenBalance) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) {
      return;
    }
    const ratio = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width)
    );
    const idx = Math.round(ratio * (columns.length - 1));
    setHoveredIndex(idx);
  };

  return (
    <div
      ref={containerRef}
      className="relative mt-12 min-h-[76px] w-full flex-1 select-none"
    >
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        preserveAspectRatio="none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIndex(null)}
        className={cn(
          'h-full w-full overflow-visible',
          hiddenBalance
            ? 'pointer-events-none cursor-default'
            : 'cursor-crosshair'
        )}
        aria-label="24h asset balance dot chart"
      >
        {!hiddenBalance && columns.length ? (
          <>
            <path d={bodyPath} fill="var(--term-text-info)" opacity="0.52" />
            {columns.map((col, idx) => {
              const fill =
                col.direction === 'up'
                  ? 'var(--term-green-default)'
                  : col.direction === 'down'
                  ? 'var(--term-red-default)'
                  : 'var(--term-green-default)';
              const isActive = hoveredIndex === idx;
              return (
                <rect
                  key={`${col.timestamp}-${idx}`}
                  x={col.x}
                  y={col.peakY}
                  width={DOT_SIZE}
                  height={DOT_SIZE}
                  rx="1"
                  fill={fill}
                  opacity={isActive ? 0.92 : 0.48}
                />
              );
            })}
          </>
        ) : (
          <path
            d={placeholderPath}
            fill="var(--term-text-info)"
            opacity="0.32"
          />
        )}

        {!hiddenBalance && hoveredSample ? (
          <rect
            x={hoveredSample.x - 2.5}
            y={hoveredSample.peakY - 2.5}
            width={DOT_SIZE + 5}
            height={DOT_SIZE + 5}
            rx="2"
            fill="none"
            stroke="var(--term-title-1)"
            strokeOpacity="0.88"
            strokeWidth="1"
          />
        ) : null}
      </svg>

      {hiddenBalance ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="rounded-term-element bg-term-bg-1/75 px-10 py-4 text-term-caption-2 font-medium text-term-text-foot">
            {t('page.terminal.assets.balanceChartHidden')}
          </span>
        </div>
      ) : null}

      {!hiddenBalance && hoveredSample
        ? (() => {
            const placeBelow =
              hoveredSample.peakY +
                DOT_SIZE +
                TOOLTIP_DOT_GAP_PX +
                TOOLTIP_ESTIMATED_HEIGHT_PX <=
              svgHeight + 8;
            const tipTop = placeBelow
              ? hoveredSample.peakY + DOT_SIZE + TOOLTIP_DOT_GAP_PX
              : hoveredSample.peakY - TOOLTIP_DOT_GAP_PX;
            const halfClamp = Math.min(124, svgWidth / 2);
            const tipLeft = Math.max(
              halfClamp,
              Math.min(svgWidth - halfClamp, hoveredSample.x + DOT_SIZE / 2)
            );
            const formattedValue = Number.isFinite(hoveredSample.value)
              ? formatUsdValue(hoveredSample.value)
              : '$0.00';

            return (
              <div
                className={cn(
                  'pointer-events-none absolute z-10 -translate-x-1/2 rounded-[7px] border border-solid border-term-line-card-sm bg-term-bg-pop px-[11px] py-[7px] text-term-caption-1 font-medium whitespace-nowrap text-term-title-1 shadow-term-pop tabular-nums',
                  !placeBelow && '-translate-y-full'
                )}
                style={{
                  left: `${tipLeft}px`,
                  top: `${tipTop}px`,
                }}
              >
                {formatShortTime(hoveredSample.timestamp)} ·{' '}
                {t('page.terminal.assets.totalBalance')} {formattedValue}
              </div>
            );
          })()
        : null}
    </div>
  );
};
