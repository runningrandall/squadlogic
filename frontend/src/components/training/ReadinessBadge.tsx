'use client';

export type TrainingReadinessStatus =
  | 'optimal'
  | 'fresh'
  | 'caution'
  | 'overtraining_risk'
  | 'rest_needed'
  | 'inactive'
  | 'insufficient_data';

const STATUS_META: Record<TrainingReadinessStatus, { label: string; classes: string }> = {
  optimal: { label: 'Optimal Build', classes: 'bg-emerald-100 text-emerald-800' },
  fresh: { label: 'Fresh / Race Ready', classes: 'bg-blue-100 text-blue-800' },
  caution: { label: 'Caution — Load Spike', classes: 'bg-amber-100 text-amber-800' },
  overtraining_risk: { label: 'Overtraining Risk', classes: 'bg-red-100 text-red-800' },
  rest_needed: { label: 'Rest Day Needed', classes: 'bg-amber-100 text-amber-900' },
  inactive: { label: '14d+ Inactive', classes: 'bg-gray-200 text-gray-700' },
  insufficient_data: { label: 'Building Baseline', classes: 'bg-gray-100 text-gray-600' },
};

export function ReadinessBadge({ status }: { status: TrainingReadinessStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.insufficient_data;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.classes}`}>
      {meta.label}
    </span>
  );
}
