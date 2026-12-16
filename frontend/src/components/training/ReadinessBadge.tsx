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
  optimal: { label: 'Optimal Build', classes: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200' },
  fresh: { label: 'Fresh / Race Ready', classes: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200' },
  caution: { label: 'Caution — Load Spike', classes: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200' },
  overtraining_risk: { label: 'Overtraining Risk', classes: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200' },
  rest_needed: { label: 'Rest Day Needed', classes: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200' },
  inactive: { label: '14d+ Inactive', classes: 'bg-sl-surface-subtle text-sl-ink' },
  insufficient_data: { label: 'Building Baseline', classes: 'bg-sl-surface-subtle text-sl-ink-muted' },
};

export function ReadinessBadge({ status }: { status: TrainingReadinessStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.insufficient_data;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.classes}`}>
      {meta.label}
    </span>
  );
}
