import React, { useId, useMemo, useState } from 'react';
import { formatUsdValue } from '@/ui/utils/number';
import type { CurveChartData } from '@/ui/views/Dashboard/components/BalanceView/useCurve';

type DotSample = {
  x: number;
  y: number;
  value: number;
  timestamp: number;
  direction: 'up' | 'down' | 'flat';
};

const SVG_WIDTH = 793;
const SVG_HEIGHT = 96;
const PAD_X = 6;
const PAD_Y = 12;
const TARGET_SAMPLES = 96;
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

export const BalanceDotChart = ({
  chartData,
  hiddenBalance,
}: {
  chartData: CurveChartData;
  hiddenBalance: boolean;
}) => {
  const patternId = useId();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const samples = useMemo<DotSample[]>(() => {
    const raw = chartData.list;
    if (!raw || raw.length < 2) {
      return [];
    }

    // Downsample evenly when backend returns dense points so pixel dots stay crisp.
    const step = Math.max(1, Math.floor(raw.length / TARGET_SAMPLES));
    const sampled = raw.filter(
      (_, idx) => idx % step === 0 || idx === raw.length - 1
    );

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
    const usableW = SVG_WIDTH - PAD_X * 2;
    const usableH = SVG_HEIGHT - PAD_Y * 2;

    return sampled.map((pt, idx) => {
      const prev = idx > 0 ? sampled[idx - 1].value : pt.value;
      const diff = pt.value - prev;
      const direction: DotSample['direction'] =
        Math.abs(diff) < 1e-6 ? 'flat' : diff > 0 ? 'up' : 'down';
      const ratioX = sampled.length > 1 ? idx / (sampled.length - 1) : 0.5;
      const rawRatioY =
        effectiveSpan > 1e-6 ? (pt.value - domainMin) / effectiveSpan : 0.5;
      const ratioY = Math.max(0, Math.min(1, rawRatioY));
      return {
        x: PAD_X + ratioX * usableW,
        y: PAD_Y + (1 - ratioY) * usableH,
        value: pt.value,
        timestamp: pt.timestamp,
        direction,
      };
    });
  }, [chartData.list]);

  const hoveredSample =
    hoveredIndex !== null && samples[hoveredIndex]
      ? samples[hoveredIndex]
      : null;

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!samples.length || hiddenBalance) {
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
    const idx = Math.round(ratio * (samples.length - 1));
    setHoveredIndex(idx);
  };

  return (
    <div className="relative mt-auto h-[96px] w-full select-none">
      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        preserveAspectRatio="none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIndex(null)}
        className="h-full w-full cursor-crosshair overflow-visible"
        aria-label="24h asset balance dot chart"
      >
        <defs>
          <pattern
            id={patternId}
            width="6"
            height="7"
            patternUnits="userSpaceOnUse"
          >
            <rect
              width="2.6"
              height="2.6"
              rx="0.6"
              fill="var(--term-text-foot)"
              opacity="0.28"
            />
          </pattern>
        </defs>

        <rect
          x="0"
          y="0"
          width={SVG_WIDTH}
          height={SVG_HEIGHT}
          fill={`url(#${patternId})`}
        />

        {!hiddenBalance &&
          samples.map((pt, idx) => {
            const fill =
              pt.direction === 'up'
                ? 'var(--term-green-default)'
                : pt.direction === 'down'
                ? 'var(--term-red-default)'
                : 'var(--term-text-foot)';
            const isActive = hoveredIndex === idx;
            return (
              <rect
                key={`${pt.timestamp}-${idx}`}
                x={pt.x - 1.8}
                y={pt.y - 1.8}
                width={isActive ? 5 : 3.6}
                height={isActive ? 5 : 3.6}
                rx="0.8"
                fill={fill}
                opacity={isActive ? 1 : 0.92}
              />
            );
          })}

        {!hiddenBalance && hoveredSample ? (
          <line
            x1={hoveredSample.x}
            x2={hoveredSample.x}
            y1={0}
            y2={SVG_HEIGHT}
            stroke="var(--term-title-1)"
            strokeOpacity="0.25"
            strokeDasharray="2 2"
          />
        ) : null}
      </svg>

      {!hiddenBalance && hoveredSample ? (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-full rounded-term-element border border-solid border-term-line-card-sm bg-term-bg-1 px-10 py-6 text-term-caption-1 whitespace-nowrap text-term-title-1 shadow-lg"
          style={{
            left: `${Math.max(
              14,
              Math.min(86, (hoveredSample.x / SVG_WIDTH) * 100)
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
