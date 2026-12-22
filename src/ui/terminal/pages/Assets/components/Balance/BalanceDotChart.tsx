import React, { useMemo, useState } from 'react';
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

const SVG_WIDTH = 826;
const SVG_HEIGHT = 94;
const DOT_SIZE = 4;
const DOT_STEP = 6;
const MAX_COLUMNS = Math.floor((SVG_WIDTH + 2) / DOT_STEP); // 138 columns
const MAX_ROWS = Math.floor((SVG_HEIGHT + 2) / DOT_STEP); // 16 rows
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

const buildColumnPath = (x: number, bottomRow: number, topRow: number) => {
  let d = '';
  for (let row = bottomRow; row < topRow; row += 1) {
    const y = SVG_HEIGHT - DOT_SIZE - row * DOT_STEP;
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
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const { columns, bodyPath } = useMemo<{
    columns: DotColumn[];
    bodyPath: string;
  }>(() => {
    const raw = chartData.list;
    if (!raw || raw.length < 2) {
      return { columns: [], bodyPath: '' };
    }

    // Resample evenly onto the fixed dot-matrix grid so columns stay uniformly spaced.
    const count = Math.min(MAX_COLUMNS, Math.max(24, raw.length));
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
      // Reserve rows 1..(MAX_ROWS - 1) so every column has a visible base underneath its peak.
      const peakRow = Math.max(
        1,
        Math.min(MAX_ROWS - 1, Math.round(1 + clampedY * (MAX_ROWS - 2)))
      );
      const colSlot = Math.round(
        (idx / Math.max(1, sampled.length - 1)) * (MAX_COLUMNS - 1)
      );
      const x = colSlot * DOT_STEP;
      const peakY = SVG_HEIGHT - DOT_SIZE - peakRow * DOT_STEP;

      mergedBodyPath += buildColumnPath(x, 0, peakRow);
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
  }, [chartData.list]);

  const placeholderPath = useMemo(() => {
    let d = '';
    for (let col = 0; col < MAX_COLUMNS; col += 1) {
      d += buildColumnPath(col * DOT_STEP, 0, 2);
    }
    return d;
  }, []);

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
    <div className="relative mt-auto h-[94px] w-full select-none">
      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        preserveAspectRatio="none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIndex(null)}
        className="h-full w-full cursor-crosshair overflow-visible"
        aria-label="24h asset balance dot chart"
      >
        {!hiddenBalance && columns.length ? (
          <>
            <path d={bodyPath} fill="var(--term-text-info)" opacity="0.72" />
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
                  x={isActive ? col.x - 0.5 : col.x}
                  y={isActive ? col.peakY - 0.5 : col.peakY}
                  width={isActive ? DOT_SIZE + 1 : DOT_SIZE}
                  height={isActive ? DOT_SIZE + 1 : DOT_SIZE}
                  rx="1"
                  fill={fill}
                  opacity={isActive ? 1 : 0.92}
                />
              );
            })}
          </>
        ) : (
          <path
            d={placeholderPath}
            fill="var(--term-text-info)"
            opacity="0.45"
          />
        )}

        {!hiddenBalance && hoveredSample ? (
          <line
            x1={hoveredSample.x + DOT_SIZE / 2}
            x2={hoveredSample.x + DOT_SIZE / 2}
            y1={0}
            y2={SVG_HEIGHT}
            stroke="var(--term-title-1)"
            strokeOpacity="0.2"
            strokeDasharray="2 2"
          />
        ) : null}
      </svg>

      {!hiddenBalance && hoveredSample ? (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-full rounded-term-element border border-solid border-term-line-card-lg bg-term-bg-1 px-10 py-6 text-term-caption-1 whitespace-nowrap text-term-title-1 shadow-lg"
          style={{
            left: `${Math.max(
              14,
              Math.min(86, ((hoveredSample.x + DOT_SIZE / 2) / SVG_WIDTH) * 100)
            )}%`,
          }}
        >
          <span className="text-term-text-foot">
            {formatShortTime(hoveredSample.timestamp)}
          </span>
          <span className="mx-6 text-term-text-sec">·</span>
          <span className="font-bold tabular-nums">
            {Number.isFinite(hoveredSample.value)
              ? formatUsdValue(hoveredSample.value)
              : '$0.00'}
          </span>
        </div>
      ) : null}
    </div>
  );
};
