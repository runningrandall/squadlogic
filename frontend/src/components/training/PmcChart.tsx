'use client';

import { useState } from 'react';

export interface PmcPoint {
  date: string;
  dailyLoad: number;
  fitnessCtl: number;
  fatigueAtl: number;
  formTsb: number;
}

export function PmcChart({
  series,
  targetPeakCtl,
}: {
  series: PmcPoint[];
  targetPeakCtl?: number | null;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-sl-border py-10 text-center text-sm text-sl-ink-muted">
        No training load data in the selected season window yet.
      </div>
    );
  }

  const width = 760;
  const height = 250;
  const pad = { top: 16, right: 20, bottom: 28, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = [
    ...series.flatMap((p) => [p.fitnessCtl, p.fatigueAtl, p.formTsb, 0]),
    ...(targetPeakCtl ? [targetPeakCtl] : []),
  ];
  const maxVal = Math.max(20, ...allVals) * 1.1;
  const minVal = Math.min(-35, ...allVals) * 1.1;
  const span = Math.max(1, maxVal - minVal);

  const xFor = (i: number) =>
    pad.left + (series.length === 1 ? plotW / 2 : (i / (series.length - 1)) * plotW);
  const yFor = (val: number) => pad.top + ((maxVal - val) / span) * plotH;

  const linePath = (getter: (p: PmcPoint) => number) =>
    series
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(getter(p)).toFixed(1)}`)
      .join(' ');

  const zeroY = yFor(0);
  const tsbAreaPath =
    `M ${xFor(0).toFixed(1)} ${zeroY.toFixed(1)} ` +
    series.map((p, i) => `L ${xFor(i).toFixed(1)} ${yFor(p.formTsb).toFixed(1)}`).join(' ') +
    ` L ${xFor(series.length - 1).toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const overreachY = yFor(-30);
  const activeIdx = hoverIdx !== null ? hoverIdx : series.length - 1;
  const activePoint = series[activeIdx];

  const tickCount = Math.min(6, series.length);
  const xTicks = Array.from({ length: tickCount }, (_, idx) => {
    const pos = tickCount === 1 ? 0 : Math.round((idx / (tickCount - 1)) * (series.length - 1));
    return { idx: pos, label: series[pos].date.slice(5) };
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5 font-medium text-sky-700 dark:text-sky-300">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-600" />
            Fitness (CTL): {activePoint.fitnessCtl}
          </span>
          <span className="flex items-center gap-1.5 font-medium text-sl-sandstone">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-orange-500" />
            Fatigue (ATL): {activePoint.fatigueAtl}
          </span>
          <span className="flex items-center gap-1.5 font-medium text-sl-success">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Form (TSB): {activePoint.formTsb}
          </span>
        </div>
        <div className="text-sl-ink-muted font-mono">
          {activePoint.date} · Daily Load: {activePoint.dailyLoad}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Performance Management Chart showing Fitness, Fatigue, and Form"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Overreaching zone below -30 TSB */}
        {overreachY < pad.top + plotH && (
          <rect
            x={pad.left}
            y={Math.max(pad.top, overreachY)}
            width={plotW}
            height={Math.max(0, pad.top + plotH - Math.max(pad.top, overreachY))}
            fill="#fee2e2"
            opacity="0.55"
          />
        )}

        {/* Horizontal gridlines */}
        {[Math.round(maxVal), Math.round(maxVal / 2), 0, -30].map((v) => {
          if (v < minVal || v > maxVal) return null;
          const y = yFor(v);
          return (
            <g key={v}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke={v === 0 ? 'var(--sl-border-strong)' : 'var(--sl-border)'}
                strokeDasharray={v === 0 ? undefined : '3 3'}
              />
              <text x={pad.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="var(--sl-ink-muted)">
                {v}
              </text>
            </g>
          );
        })}

        {/* TSB area */}
        <path d={tsbAreaPath} fill="#10b981" opacity="0.16" />
        <path d={linePath((p) => p.formTsb)} fill="none" stroke="#10b981" strokeWidth="1.5" />

        {/* Fatigue ATL */}
        <path d={linePath((p) => p.fatigueAtl)} fill="none" stroke="#f97316" strokeWidth="2" />

        {/* Fitness CTL */}
        <path d={linePath((p) => p.fitnessCtl)} fill="none" stroke="#2563eb" strokeWidth="2.5" />

        {/* Optional Target Peak CTL line */}
        {targetPeakCtl && targetPeakCtl > 0 && (
          <g>
            <line
              x1={pad.left}
              x2={pad.left + plotW}
              y1={yFor(targetPeakCtl)}
              y2={yFor(targetPeakCtl)}
              stroke="#1d4ed8"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            <text
              x={pad.left + plotW - 4}
              y={yFor(targetPeakCtl) - 4}
              textAnchor="end"
              fontSize="10"
              fill="#1d4ed8"
            >
              Goal CTL {targetPeakCtl}
            </text>
          </g>
        )}

        {/* Active hover cursor */}
        <line
          x1={xFor(activeIdx)}
          x2={xFor(activeIdx)}
          y1={pad.top}
          y2={pad.top + plotH}
          stroke="#6b7280"
          strokeDasharray="2 2"
        />
        <circle cx={xFor(activeIdx)} cy={yFor(activePoint.fitnessCtl)} r="3.5" fill="#2563eb" />
        <circle cx={xFor(activeIdx)} cy={yFor(activePoint.fatigueAtl)} r="3.5" fill="#f97316" />
        <circle cx={xFor(activeIdx)} cy={yFor(activePoint.formTsb)} r="3" fill="#10b981" />

        {/* X axis ticks */}
        {xTicks.map((t) => (
          <text
            key={t.idx}
            x={xFor(t.idx)}
            y={height - 6}
            textAnchor="middle"
            fontSize="10"
            fill="var(--sl-ink-muted)"
          >
            {t.label}
          </text>
        ))}

        {/* Invisible hover columns */}
        {series.map((p, i) => {
          const sliceW = plotW / Math.max(1, series.length);
          return (
            <rect
              key={p.date}
              x={xFor(i) - sliceW / 2}
              y={pad.top}
              width={Math.max(4, sliceW)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}
      </svg>
    </div>
  );
}
