'use client';

export interface PeriodVolumeBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  miles: number;
  elevationFeet: number;
  movingHours: number;
  rides: number;
  trainingLoad: number;
}

export type VolumeMetric = 'miles' | 'elevationFeet' | 'movingHours' | 'trainingLoad';

const METRIC_META: Record<VolumeMetric, { label: string; unit: string; color: string }> = {
  miles: { label: 'Miles', unit: 'mi', color: '#2563eb' },
  elevationFeet: { label: 'Climbing', unit: 'ft', color: '#ea580c' },
  movingHours: { label: 'Hours', unit: 'hrs', color: '#059669' },
  trainingLoad: { label: 'Training Load', unit: 'TL', color: '#7c3aed' },
};

export function VolumeBarChart({
  buckets,
  metric,
  targetValue,
}: {
  buckets: PeriodVolumeBucket[];
  metric: VolumeMetric;
  targetValue?: number | null;
}) {
  if (buckets.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-sl-border py-10 text-center text-sm text-sl-ink-muted">
        No activity volume recorded in this timeframe.
      </div>
    );
  }

  const meta = METRIC_META[metric];
  const values = buckets.map((b) => b[metric]);
  const maxVal = Math.max(1, ...values, targetValue ?? 0);
  const avgVal = values.reduce((s, v) => s + v, 0) / values.length;

  const width = 760;
  const height = 210;
  const pad = { top: 18, right: 16, bottom: 30, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const gap = 6;
  const barW = Math.max(8, (plotW - gap * (buckets.length - 1)) / buckets.length);
  const avgY = pad.top + plotH - (avgVal / maxVal) * plotH;
  const targetY =
    targetValue && targetValue > 0 ? pad.top + plotH - (targetValue / maxVal) * plotH : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-sl-ink-muted">
        <span>
          Showing <strong className="text-sl-ink">{meta.label}</strong> ({buckets.length} periods)
        </span>
        <span>
          Avg:{' '}
          <strong className="text-sl-ink">
            {metric === 'elevationFeet'
              ? Math.round(avgVal).toLocaleString()
              : avgVal.toFixed(1)}{' '}
            {meta.unit}
          </strong>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
        role="img"
        aria-label={`${meta.label} progression chart`}
      >
        {[maxVal, maxVal / 2, 0].map((v, idx) => {
          const y = pad.top + plotH - (v / maxVal) * plotH;
          return (
            <g key={idx}>
              <line x1={pad.left} x2={pad.left + plotW} y1={y} y2={y} stroke="var(--sl-border)" />
              <text x={pad.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="var(--sl-ink-muted)">
                {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)}
              </text>
            </g>
          );
        })}

        {/* Average line */}
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={avgY}
          y2={avgY}
          stroke="var(--sl-ink-muted)"
          strokeDasharray="4 3"
        />

        {/* Optional Weekly Goal Target line */}
        {targetY !== null && targetValue && (
          <g>
            <line
              x1={pad.left}
              x2={pad.left + plotW}
              y1={targetY}
              y2={targetY}
              stroke="var(--sl-success)"
              strokeWidth="1.8"
              strokeDasharray="6 4"
            />
            <text
              x={pad.left + plotW - 4}
              y={Math.max(pad.top + 10, targetY - 4)}
              textAnchor="end"
              fontSize="10"
              fill="var(--sl-success)"
            >
              Goal: {targetValue} {meta.unit}
            </text>
          </g>
        )}

        {buckets.map((bucket, idx) => {
          const val = bucket[metric];
          const barH = (val / maxVal) * plotH;
          const x = pad.left + idx * (barW + gap);
          const y = pad.top + plotH - barH;
          const showLabel = buckets.length <= 12 || idx % 2 === 0 || idx === buckets.length - 1;
          return (
            <g key={bucket.key}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(1, barH)}
                rx="3"
                fill={meta.color}
                opacity="0.88"
              >
                <title>
                  {`${bucket.label}: ${val} ${meta.unit} (${bucket.rides} rides)`}
                </title>
              </rect>
              {showLabel && (
                <text
                  x={x + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--sl-ink-muted)"
                >
                  {bucket.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
