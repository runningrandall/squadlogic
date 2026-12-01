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
}: {
  buckets: PeriodVolumeBucket[];
  metric: VolumeMetric;
}) {
  if (buckets.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400">
        No activity volume recorded in this timeframe.
      </div>
    );
  }

  const meta = METRIC_META[metric];
  const values = buckets.map((b) => b[metric]);
  const maxVal = Math.max(1, ...values);
  const avgVal = values.reduce((s, v) => s + v, 0) / values.length;

  const width = 760;
  const height = 210;
  const pad = { top: 18, right: 16, bottom: 30, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const gap = 6;
  const barW = Math.max(8, (plotW - gap * (buckets.length - 1)) / buckets.length);
  const avgY = pad.top + plotH - (avgVal / maxVal) * plotH;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>
          Showing <strong>{meta.label}</strong> ({buckets.length} periods)
        </span>
        <span>
          Avg:{' '}
          <strong>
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
              <line x1={pad.left} x2={pad.left + plotW} y1={y} y2={y} stroke="#e5e7eb" />
              <text x={pad.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7280">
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
          stroke="#6b7280"
          strokeDasharray="4 3"
        />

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
                  fill="#6b7280"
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
